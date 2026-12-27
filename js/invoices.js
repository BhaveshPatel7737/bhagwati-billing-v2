const DOC_CONFIG = {
  TAX_INVOICE: { label: 'Tax Invoice', series: 'TAX', taxable: true, containerId: 'tax-invoices-container', tbodyId: 'tax-invoices-tbody' },
  BILL_OF_SUPPLY: { label: 'Bill of Supply', series: 'BOS', taxable: false, containerId: 'bill-of-supply-container', tbodyId: 'bill-of-supply-tbody' },
  DELIVERY_CHALLAN: { label: 'Delivery Challan', series: 'DC', taxable: false, containerId: 'delivery-challan-container', tbodyId: 'delivery-challan-tbody' },
  CREDIT_NOTE: { label: 'Credit Note', series: 'CN', taxable: true, containerId: 'credit-note-container', tbodyId: 'credit-note-tbody' },
  DEBIT_NOTE: { label: 'Debit Note', series: 'DN', taxable: true, containerId: 'debit-note-container', tbodyId: 'debit-note-tbody' }
};

const Invoice = {
  lineCounter: 0,
  currentType: 'TAX_INVOICE',
  editingId: null,
  
  // Handle document type change in New Invoice form
  handleDocTypeChange() {
    const typeSelect = document.getElementById('inv-type');
    const seriesSelect = document.getElementById('inv-series');
    if (!typeSelect) return;

    const docType = typeSelect.value;
    const cfg = DOC_CONFIG[docType] || DOC_CONFIG.TAX_INVOICE;

    // Auto-sync series when creating a new document
    if (!this.editingId && seriesSelect && cfg.series) {
      seriesSelect.value = cfg.series;
      this.suggestNextNumber();
    }

    // Show/hide Reference fields for Credit Note / Debit Note
    const refSection = document.getElementById('ref-invoice-fields');
    if (refSection) {
      refSection.style.display = (docType === 'CREDIT_NOTE' || docType === 'DEBIT_NOTE') ? 'flex' : 'none';
    }

    // Show/hide Delivery Challan / Dispatch fields
    const challanSection = document.getElementById('challan-fields');
    if (challanSection) {
      challanSection.style.display = (docType === 'DELIVERY_CHALLAN') ? 'flex' : 'none';
    }

    this.calculateTotals();
  },

  // Switch between document sub-tabs in All Invoices
  switchInvoiceType(type) {
    this.currentType = type;
    
    document.querySelectorAll('.invoice-subtab').forEach(btn => {
      btn.classList.remove('active');
      if (btn.dataset.type === type) {
        btn.classList.add('active');
      }
    });
    
    // Hide all containers, show active one
    Object.keys(DOC_CONFIG).forEach(key => {
      const el = document.getElementById(DOC_CONFIG[key].containerId);
      if (el) {
        el.style.display = key === type ? 'block' : 'none';
      }
    });
    
    this.loadByType(type);
  },
  
  // Load invoices by type
  async loadByType(type) {
    try {
      const invoices = await App.get(`/invoices/type/${type}`);
      this.renderByType(type, invoices);
    } catch (error) {
      console.error('Error loading invoices:', error);
      App.showMessage('Failed to load documents', 'error');
    }
  },
  
  // Render invoices by type
  renderByType(type, invoices) {
    const cfg = DOC_CONFIG[type] || DOC_CONFIG.TAX_INVOICE;
    const tbody = document.getElementById(cfg.tbodyId);
    if (!tbody) return;
    
    if (invoices.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty">No ${cfg.label.toLowerCase()} records yet.</td></tr>`;
      return;
    }
    
    tbody.innerHTML = invoices.map(inv => `
      <tr>
        <td><strong>${inv.id}</strong></td>
        <td><strong>${inv.series}/${inv.number}</strong></td>
        <td>${new Date(inv.date).toLocaleDateString('en-IN')}</td>
        <td>${inv.customer_name || 'N/A'}</td>
        <td>${inv.truck_no || '-'}</td>
        <td style="color: var(--success); font-weight: bold;">
          ₹${Number(inv.grand_total).toLocaleString('en-IN', {minimumFractionDigits: 2})}
        </td>
        <td>
          <button class="btn btn-sm btn-primary" onclick="Invoice.editInvoice(${inv.id})" style="margin-right: 5px;">
            ✏️ Edit
          </button>
          <button class="btn btn-sm btn-warning" onclick="printInvoice(${inv.id})" style="margin-right: 5px;">
            🖨️ Print
          </button>
          <button class="btn btn-sm btn-info" onclick="printEnvelope(${inv.id})" style="margin-right: 5px;">
            📨 Envelope
          </button>
          <button class="btn btn-sm btn-danger" onclick="Invoice.deleteInvoice(${inv.id})">
            🗑️ Delete
          </button>
        </td>
      </tr>
    `).join('');
  },
  
  async loadList() {
    await this.loadByType(this.currentType);
  },
  
  // Edit invoice
  async editInvoice(id) {
    try {
      App.showMessage('Loading document...', 'info');
      
      const response = await App.get(`/invoices/${id}/edit`);
      const { invoice, lines } = response;
      
      this.editingId = id;
      App.switchTab('invoices-create');
      
      const cfg = DOC_CONFIG[invoice.type] || DOC_CONFIG.TAX_INVOICE;
      document.querySelector('#tab-invoices-create .section-header h2').textContent = `✏️ Edit ${cfg.label} #${invoice.id}`;
      
      document.getElementById('inv-type').value = invoice.type;
      document.getElementById('inv-series').value = invoice.series;
      document.getElementById('inv-number').value = invoice.number;
      document.getElementById('inv-date').value = invoice.date;
      document.getElementById('inv-customer').value = invoice.customer_id;
      document.getElementById('inv-truck').value = invoice.truck_no || '';
      document.getElementById('inv-cash-credit').value = invoice.cash_credit || 'Credit';

      if (document.getElementById('inv-ref-no')) document.getElementById('inv-ref-no').value = invoice.ref_invoice_no || '';
      if (document.getElementById('inv-ref-date')) document.getElementById('inv-ref-date').value = invoice.ref_invoice_date || '';
      if (document.getElementById('inv-reason')) document.getElementById('inv-reason').value = invoice.reason || '';
      if (document.getElementById('inv-challan-purpose')) document.getElementById('inv-challan-purpose').value = invoice.challan_purpose || '';
      if (document.getElementById('inv-transporter')) document.getElementById('inv-transporter').value = invoice.transporter_name || '';
      if (document.getElementById('inv-eway')) document.getElementById('inv-eway').value = invoice.eway_bill_no || '';
      
      document.getElementById('invoice-lines-container').innerHTML = '';
      this.lineCounter = 0;
      
      (lines || []).forEach(line => {
        this.addLine();
        const lineDiv = document.querySelector(`[data-line-id="${this.lineCounter}"]`);
        lineDiv.querySelector('.line-hsn').value = line.hsn_code || '';
        lineDiv.querySelector('.line-desc').value = line.description || '';
        lineDiv.querySelector('.line-qty').value = line.qty || 0;
        lineDiv.querySelector('.line-unit').value = line.unit || '';
        lineDiv.querySelector('.line-rate').value = line.rate || 0;
      });
      
      this.handleDocTypeChange();
      document.getElementById('cancel-edit-btn').style.display = 'inline-block';
      
      setTimeout(() => {
        document.getElementById('tab-invoices-create').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
      
      App.showMessage('✅ Document loaded for editing', 'success');
    } catch (error) {
      console.error('Edit invoice error:', error);
      App.showMessage('Failed to load document for editing', 'error');
    }
  },
  
  async deleteInvoice(id) {
    if (!confirm('⚠️ Delete this document? This action cannot be undone!')) return;
    
    try {
      await App.delete(`/invoices/${id}`);
      App.showMessage('✅ Document deleted successfully', 'success');
      this.loadList();
    } catch (error) {
      console.error('Delete invoice error:', error);
      App.showMessage('Failed to delete document', 'error');
    }
  },
  
  cancelEdit() {
    this.editingId = null;
    document.querySelector('#tab-invoices-create .section-header h2').textContent = '📄 Create New Invoice';
    document.getElementById('cancel-edit-btn').style.display = 'none';
    this.resetForm();
  },
  
  addLine() {
    this.lineCounter++;
    const container = document.getElementById('invoice-lines-container');
    
    const lineDiv = document.createElement('div');
    lineDiv.className = 'invoice-line';
    lineDiv.dataset.lineId = this.lineCounter;
    lineDiv.innerHTML = `
      <div class="form-group">
        <label>HSN</label>
        <input type="text" class="line-hsn" placeholder="4401">
      </div>
      <div class="form-group">
        <label>Description</label>
        <input type="text" class="line-desc" placeholder="Plywood 8mm" required>
      </div>
      <div class="form-group">
        <label>Qty</label>
        <input type="number" class="line-qty" placeholder="0" step="0.01" required>
      </div>
      <div class="form-group">
        <label>Unit</label>
        <input type="text" class="line-unit" placeholder="Sheets" required>
      </div>
      <div class="form-group">
        <label>Rate (₹)</label>
        <input type="number" class="line-rate" placeholder="0.00" step="0.01" required>
      </div>
      <div class="form-group">
        <label>Amount</label>
        <div class="line-amount">₹0.00</div>
      </div>
      <div class="form-group">
        <label>&nbsp;</label>
        <button type="button" class="btn btn-sm btn-danger" onclick="Invoice.removeLine(${this.lineCounter})">
          🗑️
        </button>
      </div>
    `;
    
    container.appendChild(lineDiv);
    
    // Recalculate live when HSN, qty, or rate changes
    lineDiv.querySelectorAll('.line-hsn, .line-qty, .line-rate').forEach(input => {
      input.addEventListener('input', () => this.calculateTotals());
    });
  },
  
  removeLine(lineId) {
    const line = document.querySelector(`[data-line-id="${lineId}"]`);
    if (line) {
      line.remove();
      this.calculateTotals();
    }
  },
  
  // FIX: Live GST calculation matching server-side calcTotalsFromLines
  calculateTotals() {
    const docType = document.getElementById('inv-type')?.value || 'TAX_INVOICE';
    const isTaxableDoc = ['TAX_INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE'].includes(docType);

    // Find selected customer state code to determine intra vs inter-state
    const customerId = parseInt(document.getElementById('inv-customer')?.value);
    const customer = (typeof Customer !== 'undefined' && Array.isArray(Customer.data))
      ? Customer.data.find(c => Number(c.id) === customerId)
      : null;
    const isIntraState = !customer || String(customer.state_code || '24') === '24';

    // Build HSN rate lookup from loaded HSN master
    const hsnMap = {};
    if (typeof HSN !== 'undefined' && Array.isArray(HSN.data)) {
      HSN.data.forEach(h => {
        hsnMap[String(h.hsn_code).trim()] = {
          rate: parseFloat(h.gst_rate_percent) || 0,
          exempt: Boolean(h.exempt_for_bos)
        };
      });
    }

    let taxableValue = 0;
    let cgstAmount = 0;
    let sgstAmount = 0;
    let igstAmount = 0;
    
    document.querySelectorAll('.invoice-line').forEach(line => {
      const hsnCode = (line.querySelector('.line-hsn')?.value || '').trim();
      const qty = parseFloat(line.querySelector('.line-qty')?.value) || 0;
      const rate = parseFloat(line.querySelector('.line-rate')?.value) || 0;
      const amount = qty * rate;
      
      const amtEl = line.querySelector('.line-amount');
      if (amtEl) amtEl.textContent = `₹${amount.toFixed(2)}`;
      taxableValue += amount;

      const hsnInfo = hsnMap[hsnCode] || { rate: 0, exempt: false };
      if (isTaxableDoc && !hsnInfo.exempt && hsnInfo.rate > 0) {
        if (isIntraState) {
          cgstAmount += amount * (hsnInfo.rate / 2) / 100;
          sgstAmount += amount * (hsnInfo.rate / 2) / 100;
        } else {
          igstAmount += amount * hsnInfo.rate / 100;
        }
      }
    });

    const exactTotal = taxableValue + cgstAmount + sgstAmount + igstAmount;
    const grandTotal = Math.round(exactTotal);
    
    document.getElementById('total-taxable').textContent = `₹${taxableValue.toFixed(2)}`;
    document.getElementById('total-cgst').textContent = `₹${cgstAmount.toFixed(2)}`;
    document.getElementById('total-sgst').textContent = `₹${sgstAmount.toFixed(2)}`;
    document.getElementById('total-igst').textContent = `₹${igstAmount.toFixed(2)}`;
    document.getElementById('total-grand').textContent = `₹${grandTotal.toFixed(2)}`;
    document.getElementById('total-words').textContent = (typeof numberToWordsIndian === 'function')
      ? numberToWordsIndian(grandTotal)
      : this.numberToWords(grandTotal);
  },
  
  numberToWords(num) {
    if (num === 0) return 'Zero Rupees Only';
    return `Rupees ${Math.round(num)} Only`;
  },
  
  // FIX: Suggest and auto-fill next invoice number when creating new
  async suggestNextNumber() {
    const series = document.getElementById('inv-series')?.value;
    if (!series) return;
    try {
      const result = await App.get(`/invoices/next/${series}`);
      const nextNum = result.next_number;
      const hintEl = document.getElementById('next-number-hint');
      if (hintEl) hintEl.textContent = `Next: ${nextNum}`;

      // Auto-populate the number input if not editing
      const numInput = document.getElementById('inv-number');
      if (!this.editingId && numInput) {
        numInput.value = nextNum;
      }
    } catch (error) {
      console.error('Error getting next number:', error);
    }
  },
  
  async create() {
    const type = document.getElementById('inv-type').value;
    const series = document.getElementById('inv-series').value;
    const number = document.getElementById('inv-number').value || null;
    const date = document.getElementById('inv-date').value;
    const customer_id = parseInt(document.getElementById('inv-customer').value);
    const truck_no = document.getElementById('inv-truck').value;
    const cash_credit = document.getElementById('inv-cash-credit').value;

    const ref_invoice_no = document.getElementById('inv-ref-no')?.value.trim() || null;
    const ref_invoice_date = document.getElementById('inv-ref-date')?.value || null;
    const reason = document.getElementById('inv-reason')?.value || null;
    const challan_purpose = document.getElementById('inv-challan-purpose')?.value || null;
    const transporter_name = document.getElementById('inv-transporter')?.value.trim() || null;
    const eway_bill_no = document.getElementById('inv-eway')?.value.trim() || null;
    
    if (!customer_id) {
      App.showMessage('Please select a customer', 'error');
      return;
    }
    
    const lines = [];
    document.querySelectorAll('.invoice-line').forEach(line => {
      const hsn_code = line.querySelector('.line-hsn').value.trim();
      const description = line.querySelector('.line-desc').value.trim();
      const qty = parseFloat(line.querySelector('.line-qty').value) || 0;
      const unit = line.querySelector('.line-unit').value.trim();
      const rate = parseFloat(line.querySelector('.line-rate').value) || 0;
      
      if (qty > 0 && rate > 0 && description) {
        lines.push({ hsn_code, description, qty, unit, rate });
      }
    });
    
    if (lines.length === 0) {
      App.showMessage('Please add at least one item', 'error');
      return;
    }

    const payload = {
      type, series, number, date, customer_id, truck_no, cash_credit,
      ref_invoice_no, ref_invoice_date, reason,
      challan_purpose, transporter_name, eway_bill_no,
      lines
    };
    
    try {
      let result;
      if (this.editingId) {
        result = await App.put(`/invoices/${this.editingId}`, payload);
        App.showMessage(`✅ ${result.series}/${result.number} updated! Total: ₹${result.grand_total}`, 'success');
      } else {
        result = await App.post('/invoices', payload);
        App.showMessage(`✅ ${result.series}/${result.number} created! Total: ₹${result.grand_total}`, 'success');
      }
      
      this.editingId = null;
      this.resetForm();
      document.querySelector('#tab-invoices-create .section-header h2').textContent = '📄 Create New Invoice';
      
      this.currentType = type;
      App.switchTab('invoices-list');
      this.switchInvoiceType(type);
    } catch (error) {
      console.error('Error saving invoice:', error);
      App.showMessage('Failed to save document', 'error');
    }
  },
  
  resetForm() {
    document.getElementById('invoice-form').reset();
    document.getElementById('invoice-lines-container').innerHTML = '';
    this.lineCounter = 0;
    this.addLine();
    this.handleDocTypeChange();
    this.calculateTotals();
    App.setCurrentDate();
    document.getElementById('cancel-edit-btn').style.display = 'none';
  }
};
