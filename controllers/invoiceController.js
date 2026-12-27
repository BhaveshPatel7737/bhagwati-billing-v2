const db = require('../database/db');

class InvoiceController {
  // Get all invoices with customer details
  static async getAll(req, res) {
    try {
      const { data, error } = await db
        .from('invoices')
        .select(`
          *,
          customers (
            name,
            gstin,
            address,
            state,
            state_code
          )
        `)
        .order('id', { ascending: false });
      
      if (error) throw error;
      
      const rows = (data || []).map(invoice => ({
        ...invoice,
        customer_name: invoice.customers?.name || '',
        customer_gstin: invoice.customers?.gstin || '',
        customer_address: invoice.customers?.address || '',
        customer_state: invoice.customers?.state || '',
        customer_state_code: invoice.customers?.state_code || ''
      }));
      
      res.json(rows);
    } catch (error) {
      console.error('Get invoices error:', error);
      res.status(500).json({ error: error.message });
    }
  }

  // Get invoices by type
  static async getByType(req, res) {
    try {
      const { data, error } = await db
        .from('invoices')
        .select(`*, customers(name, gstin, address, state, state_code)`)
        .eq('type', req.params.type)
        .order('id', { ascending: false });
      if (error) throw error;
      const rows = (data || []).map(inv => ({
        ...inv,
        customer_name: inv.customers?.name || ''
      }));
      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  // Get next invoice number (numeric safe max calculation)
  static async getNextNumber(req, res) {
    try {
      const { data, error } = await db
        .from('invoices')
        .select('number')
        .eq('series', req.params.series);
      
      if (error) throw error;
      
      const maxNum = (data || []).reduce((max, row) => {
        const n = parseInt(row.number, 10);
        return !isNaN(n) && n > max ? n : max;
      }, 0);

      res.json({ next_number: maxNum + 1 });
    } catch (error) {
      console.error('Get next number error:', error);
      res.status(500).json({ error: error.message });
    }
  }

  // Calculate GST per line using HSN rate from DB
  static async calcTotalsFromLines(lines, customer, type) {
    const hsnCodes = [...new Set(lines.map(l => String(l.hsn_code || '').trim()).filter(Boolean))];
    
    let hsnMap = {};
    if (hsnCodes.length > 0) {
      const { data: hsnRows, error: hsnError } = await db
        .from('hsn')
        .select('hsn_code, gst_rate_percent, exempt_for_bos')
        .in('hsn_code', hsnCodes);
      
      if (hsnError) {
        console.error('HSN lookup error:', hsnError.message);
      }

      (hsnRows || []).forEach(h => {
        hsnMap[String(h.hsn_code).trim()] = {
          rate: parseFloat(h.gst_rate_percent) || 0,
          exempt: Boolean(h.exempt_for_bos)
        };
      });
    }

    const isIntraState = String(customer.state_code || '24') === '24'; // Gujarat = intra-state
    // Tax applies to TAX_INVOICE, CREDIT_NOTE, and DEBIT_NOTE (not BILL_OF_SUPPLY or DELIVERY_CHALLAN)
    const isTaxableDoc = ['TAX_INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE'].includes(type);

    let taxableValue = 0;
    let cgstAmount = 0;
    let sgstAmount = 0;
    let igstAmount = 0;

    const processedLines = lines.map(line => {
      const lineAmount = (parseFloat(line.qty) || 0) * (parseFloat(line.rate) || 0);
      taxableValue += lineAmount;

      const code = String(line.hsn_code || '').trim();
      const hsnInfo = hsnMap[code] || { rate: 0, exempt: false };
      const gstRate = hsnInfo.rate;
      const isExempt = hsnInfo.exempt;

      let lineCgst = 0, lineSgst = 0, lineIgst = 0;

      if (isTaxableDoc && !isExempt && gstRate > 0) {
        if (isIntraState) {
          lineCgst = lineAmount * (gstRate / 2) / 100;
          lineSgst = lineAmount * (gstRate / 2) / 100;
        } else {
          lineIgst = lineAmount * gstRate / 100;
        }
      }

      cgstAmount += lineCgst;
      sgstAmount += lineSgst;
      igstAmount += lineIgst;

      return {
        ...line,
        amount: lineAmount,
        gst_rate: gstRate,
        cgst: lineCgst,
        sgst: lineSgst,
        igst: lineIgst
      };
    });

    const exactTotal = taxableValue + cgstAmount + sgstAmount + igstAmount;
    const roundedTotal = Math.round(exactTotal);
    const roundOff = parseFloat((roundedTotal - exactTotal).toFixed(2));

    return {
      processedLines,
      taxableValue: parseFloat(taxableValue.toFixed(2)),
      cgstAmount: parseFloat(cgstAmount.toFixed(2)),
      sgstAmount: parseFloat(sgstAmount.toFixed(2)),
      igstAmount: parseFloat(igstAmount.toFixed(2)),
      roundOff,
      grandTotal: roundedTotal
    };
  }

  // Create invoice / document
  static async create(req, res) {
    const {
      type, series, number, date, customer_id, truck_no, cash_credit,
      ref_invoice_no, ref_invoice_date, reason,
      challan_purpose, transporter_name, eway_bill_no,
      lines
    } = req.body;

    if (!lines || lines.length === 0) {
      return res.status(400).json({ error: 'No lines provided' });
    }

    try {
      const { data: customer, error: customerError } = await db
        .from('customers')
        .select('*')
        .eq('id', customer_id)
        .single();
      
      if (customerError || !customer) {
        return res.status(400).json({ error: 'Customer not found' });
      }

      const totals = await InvoiceController.calcTotalsFromLines(lines, customer, type);

      // Use provided number or generate next safely
      let finalNumber = number ? parseInt(number, 10) : null;
      if (!finalNumber || isNaN(finalNumber)) {
        const { data: numRows } = await db
          .from('invoices')
          .select('number')
          .eq('series', series);
        const maxNum = (numRows || []).reduce((max, row) => {
          const n = parseInt(row.number, 10);
          return !isNaN(n) && n > max ? n : max;
        }, 0);
        finalNumber = maxNum + 1;
      }

      const { data: invoiceData, error: invoiceError } = await db
        .from('invoices')
        .insert([{
          type, series, number: finalNumber, date,
          customer_id, truck_no, cash_credit,
          ref_invoice_no: ref_invoice_no || null,
          ref_invoice_date: ref_invoice_date || null,
          reason: reason || null,
          challan_purpose: challan_purpose || null,
          transporter_name: transporter_name || null,
          eway_bill_no: eway_bill_no || null,
          taxable_value: totals.taxableValue,
          cgst_amount: totals.cgstAmount,
          sgst_amount: totals.sgstAmount,
          igst_amount: totals.igstAmount,
          round_off: totals.roundOff,
          grand_total: totals.grandTotal
        }])
        .select('id')
        .single();
      
      if (invoiceError) throw invoiceError;
      const invoiceId = invoiceData.id;

      const linesData = totals.processedLines.map(line => ({
        invoice_id: invoiceId,
        hsn_code: line.hsn_code,
        description: line.description,
        qty: line.qty,
        unit: line.unit,
        rate: line.rate,
        amount: line.amount
      }));

      const { error: linesError } = await db
        .from('invoice_lines')
        .insert(linesData);
      
      if (linesError) throw linesError;

      res.json({
        id: invoiceId,
        series,
        number: finalNumber,
        grand_total: totals.grandTotal,
        taxable_value: totals.taxableValue,
        cgst_amount: totals.cgstAmount,
        sgst_amount: totals.sgstAmount,
        igst_amount: totals.igstAmount,
        message: 'Document created'
      });
    } catch (error) {
      console.error('Create invoice error:', error);
      res.status(500).json({ error: error.message });
    }
  }

  // Update invoice / document
  static async update(req, res) {
    const invoiceId = req.params.id;
    const {
      type, series, number, date, customer_id, truck_no, cash_credit,
      ref_invoice_no, ref_invoice_date, reason,
      challan_purpose, transporter_name, eway_bill_no,
      lines
    } = req.body;
    try {
      await db.from('invoice_lines').delete().eq('invoice_id', invoiceId);

      const { data: customer } = await db
        .from('customers')
        .select('*')
        .eq('id', customer_id)
        .single();

      const totals = await InvoiceController.calcTotalsFromLines(lines, customer, type);

      const { error } = await db
        .from('invoices')
        .update({
          type, series, number, date, customer_id, truck_no, cash_credit,
          ref_invoice_no: ref_invoice_no || null,
          ref_invoice_date: ref_invoice_date || null,
          reason: reason || null,
          challan_purpose: challan_purpose || null,
          transporter_name: transporter_name || null,
          eway_bill_no: eway_bill_no || null,
          taxable_value: totals.taxableValue,
          cgst_amount: totals.cgstAmount,
          sgst_amount: totals.sgstAmount,
          igst_amount: totals.igstAmount,
          round_off: totals.roundOff,
          grand_total: totals.grandTotal
        })
        .eq('id', invoiceId);
      if (error) throw error;

      const linesData = totals.processedLines.map(line => ({
        invoice_id: invoiceId,
        hsn_code: line.hsn_code,
        description: line.description,
        qty: line.qty,
        unit: line.unit,
        rate: line.rate,
        amount: line.amount
      }));
      await db.from('invoice_lines').insert(linesData);

      res.json({
        id: invoiceId,
        series,
        number,
        grand_total: totals.grandTotal,
        message: 'Document updated'
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  // Delete invoice
  static async delete(req, res) {
    try {
      await db.from('invoice_lines').delete().eq('invoice_id', req.params.id);
      const { error } = await db.from('invoices').delete().eq('id', req.params.id);
      if (error) throw error;
      res.json({ message: 'Invoice deleted' });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  // Get single invoice for edit
  static async getById(req, res) {
    try {
      const { data: invoice, error: invError } = await db
        .from('invoices')
        .select('*, customers(name, gstin, address, state, state_code, mobile)')
        .eq('id', req.params.id)
        .single();
      if (invError || !invoice) return res.status(404).json({ error: 'Invoice not found' });
      
      const { data: lines, error: lineError } = await db
        .from('invoice_lines')
        .select('*')
        .eq('invoice_id', req.params.id);
      if (lineError) throw lineError;
      
      res.json({ 
        invoice: {
          ...invoice,
          customer_name: invoice.customers?.name || '',
          customer_gstin: invoice.customers?.gstin || '',
          customer_address: invoice.customers?.address || '',
          customer_state: invoice.customers?.state || '',
          customer_state_code: invoice.customers?.state_code || '',
          customer_mobile: invoice.customers?.mobile || ''
        },
        lines 
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }
}

module.exports = InvoiceController;
