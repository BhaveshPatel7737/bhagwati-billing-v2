// Company Configuration
const COMPANY_INFO = {
  name: "BHAGWATI WOOD PROCESS",
  tagline: "Manufacturers of Flush Doors & Plywood",
  address: "Survey No. 728, Tintoda Road, At Bhoyan Rathod, Gandhinagar, Gujarat, 382422",
  gstin: "24AOAPP7767B1ZZ",
  state: "Gujarat",
  state_code: "24",
  phone: "+91 9427543225",
  email: "bwp9675@gmail.com",
  bank: {
    name: "Indian Overseas Bank",
    account: "033733000000036 (C.A.)",
    ifsc: "IOBA0000337",
    branch: "KALOL (GANDHINAGAR)"
  },
  logo: "/logo.png"
};

// Format Indian currency numbers cleanly (e.g. 1,25,000.00)
function formatINR(num) {
  const val = Number(num || 0);
  return val.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

// Main print function - DOWNLOAD AS PDF
async function printInvoice(invoiceId) {
  try {
    App.showMessage('Generating PDF...', 'info');
    
    const response = await fetch(`${API_BASE}/invoices/${invoiceId}/edit`);
    const data = await response.json();
    
    // Create invisible iframe
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = 'none';
    document.body.appendChild(iframe);
    
    // Write invoice HTML to iframe
    const iframeDoc = iframe.contentWindow.document;
    iframeDoc.open();
    iframeDoc.write(generateInvoiceHTML(data.invoice, data.lines || []));
    iframeDoc.close();
    
    // Wait for content to load
    iframe.onload = function() {
      setTimeout(() => {
        try {
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
          
          App.showMessage('✅ Print dialog opened - Select "Save as PDF"', 'success');
          
          iframe.contentWindow.onafterprint = function() {
            if (document.body.contains(iframe)) {
              document.body.removeChild(iframe);
            }
          };
          
          setTimeout(() => {
            if (document.body.contains(iframe)) {
              document.body.removeChild(iframe);
            }
          }, 1500);
          
        } catch (error) {
          console.error('Print error:', error);
          App.showMessage('Print failed - please try again', 'error');
          if (document.body.contains(iframe)) {
            document.body.removeChild(iframe);
          }
        }
      }, 500);
    };
    
  } catch (error) {
    console.error('Print error:', error);
    App.showMessage('Failed to generate invoice', 'error');
  }
}

// Number to words converter (Indian system)
function numberToWordsIndian(num) {
  if (!num || num === 0) return "Zero Rupees Only";
  
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
  const teens = ['Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  
  function convertLessThanThousand(n) {
    if (n === 0) return '';
    if (n < 10) return ones[n];
    if (n < 20) return teens[n - 10];
    if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
    return ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + convertLessThanThousand(n % 100) : '');
  }
  
  function convertToWords(n) {
    if (n === 0) return 'Zero';
    
    const crore = Math.floor(n / 10000000);
    const lakh = Math.floor((n % 10000000) / 100000);
    const thousand = Math.floor((n % 100000) / 1000);
    const hundred = n % 1000;
    
    let result = '';
    if (crore > 0) result += convertLessThanThousand(crore) + ' Crore ';
    if (lakh > 0) result += convertLessThanThousand(lakh) + ' Lakh ';
    if (thousand > 0) result += convertLessThanThousand(thousand) + ' Thousand ';
    if (hundred > 0) result += convertLessThanThousand(hundred);
    
    return result.trim();
  }
  
  const amount = Math.round(num);
  const paise = Math.round((num - amount) * 100);
  
  let words = 'Rupees ' + convertToWords(amount);
  if (paise > 0) words += ' and ' + convertToWords(paise) + ' Paise';
  words += ' Only';
  
  return words;
}

// Group invoice lines by HSN code for HSN-Wise Tax Summary
function buildHsnSummary(invoice, lines) {
  const isTaxInvoice = invoice.type === 'TAX_INVOICE';
  const isIntraState = String(invoice.customer_state_code || '24') === COMPANY_INFO.state_code;

  // Build HSN rate lookup from loaded HSN master (if available on frontend)
  const hsnRateLookup = {};
  if (typeof HSN !== 'undefined' && Array.isArray(HSN.data)) {
    HSN.data.forEach(h => {
      hsnRateLookup[String(h.hsn_code).trim()] = {
        rate: parseFloat(h.gst_rate_percent) || 0,
        exempt: Boolean(h.exempt_for_bos)
      };
    });
  }

  // Fallback overall effective GST rate if HSN master isn't loaded in memory
  const totalTaxable = Number(invoice.taxable_value || 0);
  const totalTax = Number(invoice.cgst_amount || 0) + Number(invoice.sgst_amount || 0) + Number(invoice.igst_amount || 0);
  const fallbackRate = totalTaxable > 0 ? Math.round((totalTax / totalTaxable) * 1000) / 10 : 0;

  const groups = {};
  (lines || []).forEach(line => {
    const code = String(line.hsn_code || 'N/A').trim();
    const amt = Number(line.amount || ((Number(line.qty) || 0) * (Number(line.rate) || 0)));

    let gstRate = 0;
    if (isTaxInvoice) {
      if (line.gst_rate !== undefined && line.gst_rate !== null) {
        gstRate = Number(line.gst_rate) || 0;
      } else if (hsnRateLookup[code]) {
        gstRate = hsnRateLookup[code].exempt ? 0 : hsnRateLookup[code].rate;
      } else {
        gstRate = fallbackRate;
      }
    }

    if (!groups[code]) {
      groups[code] = {
        hsn_code: code,
        taxable_value: 0,
        gst_rate: gstRate,
        cgst: 0,
        sgst: 0,
        igst: 0,
        total_tax: 0
      };
    }

    groups[code].taxable_value += amt;
    if (isTaxInvoice && gstRate > 0) {
      if (isIntraState) {
        const halfTax = amt * (gstRate / 2) / 100;
        groups[code].cgst += halfTax;
        groups[code].sgst += halfTax;
        groups[code].total_tax += halfTax * 2;
      } else {
        const fullTax = amt * gstRate / 100;
        groups[code].igst += fullTax;
        groups[code].total_tax += fullTax;
      }
    }
  });

  return {
    rows: Object.values(groups),
    isIntraState,
    isTaxInvoice
  };
}

// Generate Option 3: Compact Industrial & Dispatch-Focused GST Invoice HTML
function generateInvoiceHTML(invoice, lines) {
  const isTaxInvoice = invoice.type === 'TAX_INVOICE';
  const hsnSummary = buildHsnSummary(invoice, lines);
  const isIntraState = hsnSummary.isIntraState;

  const totalTaxable = Number(invoice.taxable_value || 0);
  const cgstAmt = Number(invoice.cgst_amount || 0);
  const sgstAmt = Number(invoice.sgst_amount || 0);
  const igstAmt = Number(invoice.igst_amount || 0);
  const totalTax = cgstAmt + sgstAmt + igstAmt;
  const roundOff = Number(invoice.round_off || 0);
  const grandTotal = Number(invoice.grand_total || 0);

  const cgstPct = totalTaxable > 0 && cgstAmt > 0 ? ((cgstAmt / totalTaxable) * 100).toFixed(1).replace(/\.0$/, '') : '';
  const sgstPct = totalTaxable > 0 && sgstAmt > 0 ? ((sgstAmt / totalTaxable) * 100).toFixed(1).replace(/\.0$/, '') : '';
  const igstPct = totalTaxable > 0 && igstAmt > 0 ? ((igstAmt / totalTaxable) * 100).toFixed(1).replace(/\.0$/, '') : '';

  const minItemRows = 10;
  const emptyRowCount = Math.max(0, minItemRows - (lines || []).length);

  const formattedDate = invoice.date
    ? new Date(invoice.date).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' })
    : 'N/A';

  const buyerStateDisplay = invoice.customer_state
    ? `${invoice.customer_state}${invoice.customer_state_code ? ' (' + invoice.customer_state_code + ')' : ''}`
    : 'N/A';

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Invoice ${invoice.series || ''}/${invoice.number || ''}</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Noto+Sans:wght@400;600;700;800&display=swap');

    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }

    @page {
      size: A4 portrait;
      margin: 7mm;
    }

    body {
      font-family: 'Noto Sans', 'Segoe UI', Arial, sans-serif;
      color: #1c1917;
      background: #ffffff;
      font-size: 11.5px;
      line-height: 1.38;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    .invoice-sheet {
      width: 100%;
      max-width: 196mm;
      margin: 0 auto;
      background: #ffffff;
    }

    /* ===== TOP BRAND HEADER ===== */
    .top-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-bottom: 8px;
      gap: 14px;
    }

    .brand-logo {
      flex: 0 0 auto;
      display: flex;
      align-items: center;
    }

    .brand-logo img {
      height: 66px;
      width: auto;
      max-width: 210px;
      object-fit: contain;
    }

    .company-info {
      text-align: right;
      flex: 1;
    }

    .company-title {
      font-size: 18px;
      font-weight: 800;
      color: #3b5e2b;
      letter-spacing: 0.4px;
      line-height: 1.15;
    }

    .company-subtitle {
      font-size: 11.5px;
      font-weight: 700;
      color: #4a2e1b;
      margin-bottom: 3px;
    }

    .company-meta {
      font-size: 10.5px;
      color: #292524;
      line-height: 1.4;
    }

    /* ===== TITLE BANNER ===== */
    .title-banner {
      background: #4a2e1b;
      color: #ffffff;
      text-align: center;
      font-size: 15px;
      font-weight: 800;
      letter-spacing: 1.5px;
      padding: 5px 10px;
      border: 1.5px solid #3a2314;
    }

    .copy-strip {
      text-align: right;
      font-size: 9.5px;
      font-weight: 700;
      color: #44403c;
      padding: 3px 2px 5px 2px;
      letter-spacing: 0.3px;
    }

    /* ===== CONSIGNEE & DISPATCH GRID ===== */
    .party-dispatch-box {
      display: grid;
      grid-template-columns: 1.35fr 1fr;
      border: 1.5px solid #4a2e1b;
      margin-bottom: 8px;
    }

    .party-col {
      padding: 8px 10px;
      border-right: 1.5px solid #4a2e1b;
    }

    .dispatch-col {
      padding: 8px 10px;
      background: #faf8f5;
    }

    .section-label {
      font-size: 10.5px;
      font-weight: 800;
      color: #3b5e2b;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      margin-bottom: 4px;
    }

    .buyer-name {
      font-size: 12.5px;
      font-weight: 800;
      color: #1c1917;
      margin-bottom: 2px;
    }

    .party-text {
      font-size: 11px;
      color: #292524;
      line-height: 1.42;
    }

    .dispatch-table {
      width: 100%;
      border-collapse: collapse;
    }

    .dispatch-table td {
      padding: 2px 0;
      font-size: 11px;
      vertical-align: top;
    }

    .dispatch-table td.d-label {
      font-weight: 700;
      color: #4a2e1b;
      width: 44%;
    }

    .dispatch-table td.d-val {
      font-weight: 600;
      color: #1c1917;
    }

    /* ===== MAIN ITEMS TABLE ===== */
    .items-table {
      width: 100%;
      border-collapse: collapse;
      border: 1.5px solid #4a2e1b;
      margin-bottom: 8px;
    }

    .items-table thead th {
      background: #f3efe9;
      color: #1c1917;
      font-weight: 800;
      font-size: 11px;
      padding: 6px 6px;
      border: 1px solid #4a2e1b;
      text-align: center;
    }

    .items-table tbody td {
      padding: 5px 7px;
      border-left: 1px solid #78716c;
      border-right: 1px solid #78716c;
      border-bottom: 1px solid #d6d3d1;
      font-size: 11px;
      height: 23px;
    }

    .items-table tbody tr:last-child td {
      border-bottom: 1.5px solid #4a2e1b;
    }

    .text-center { text-align: center; }
    .text-left { text-align: left; }
    .text-right { text-align: right; }
    .fw-bold { font-weight: 700; }

    /* ===== LOWER GRID: HSN SUMMARY + TOTALS ===== */
    .lower-grid {
      display: grid;
      grid-template-columns: 1.55fr 1fr;
      gap: 10px;
      align-items: start;
      margin-bottom: 8px;
    }

    .hsn-box-title {
      font-size: 11px;
      font-weight: 800;
      color: #1c1917;
      margin-bottom: 4px;
    }

    .hsn-table {
      width: 100%;
      border-collapse: collapse;
      border: 1.5px solid #4a2e1b;
      font-size: 10px;
    }

    .hsn-table th {
      background: #f3efe9;
      color: #1c1917;
      font-weight: 800;
      padding: 5px 4px;
      border: 1px solid #4a2e1b;
      text-align: center;
    }

    .hsn-table td {
      padding: 5px 5px;
      border: 1px solid #78716c;
      text-align: right;
      font-weight: 600;
    }

    .hsn-table td.hsn-code-cell {
      text-align: center;
      font-weight: 700;
    }

    .totals-box {
      border: 1.5px solid #4a2e1b;
      background: #ffffff;
    }

    .totals-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11px;
    }

    .totals-table td {
      padding: 4px 8px;
    }

    .totals-table td.t-label {
      text-align: right;
      font-weight: 700;
      color: #292524;
    }

    .totals-table td.t-val {
      text-align: right;
      font-weight: 700;
      color: #1c1917;
      width: 44%;
    }

    .totals-table tr.tax-subtotal td {
      border-top: 1px solid #d6d3d1;
      font-weight: 800;
    }

    .totals-table tr.grand-total-row td {
      background: #f3efe9;
      border-top: 1.5px solid #4a2e1b;
      border-bottom: 1.5px solid #4a2e1b;
      font-size: 13px;
      font-weight: 800;
      color: #1c1917;
      padding: 6px 8px;
    }

    .words-box {
      padding: 6px 8px;
      font-size: 10.5px;
      background: #faf8f5;
    }

    .words-label {
      font-weight: 800;
      color: #4a2e1b;
      margin-bottom: 2px;
    }

    /* ===== FOOTER: BANK, TERMS & SIGNATURE ===== */
    .footer-grid {
      display: grid;
      grid-template-columns: 1.55fr 1fr;
      border: 1.5px solid #4a2e1b;
    }

    .footer-left {
      border-right: 1.5px solid #4a2e1b;
    }

    .bank-block {
      padding: 7px 10px;
      border-bottom: 1.5px solid #4a2e1b;
      background: #faf8f5;
      font-size: 10.5px;
      line-height: 1.42;
    }

    .terms-block {
      padding: 7px 10px;
      font-size: 9.8px;
      line-height: 1.42;
      color: #292524;
    }

    .footer-block-title {
      font-size: 10.5px;
      font-weight: 800;
      color: #1c1917;
      text-transform: uppercase;
      margin-bottom: 3px;
    }

    .sign-block {
      padding: 10px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      align-items: center;
      text-align: center;
      min-height: 132px;
    }

    .for-company {
      font-size: 11px;
      font-weight: 800;
      color: #1c1917;
    }

    .seal-hint {
      font-size: 9.5px;
      color: #57534e;
      margin-top: 2px;
    }

    .auth-sign {
      font-size: 11px;
      font-weight: 700;
      color: #1c1917;
      border-top: 1px solid #4a2e1b;
      padding-top: 4px;
      width: 82%;
    }

    @media print {
      body {
        margin: 0;
        padding: 0;
      }
      .invoice-sheet {
        max-width: 100%;
      }
    }
  </style>
</head>
<body>
  <div class="invoice-sheet">

    <!-- TOP HEADER -->
    <div class="top-header">
      <div class="brand-logo">
        <img src="${COMPANY_INFO.logo}" alt="${COMPANY_INFO.name}" onerror="this.style.display='none'">
      </div>
      <div class="company-info">
        <div class="company-title">${COMPANY_INFO.name}</div>
        <div class="company-subtitle">${COMPANY_INFO.tagline}</div>
        <div class="company-meta">
          ${COMPANY_INFO.address}<br>
          <strong>GSTIN:</strong> ${COMPANY_INFO.gstin} &nbsp;|&nbsp; <strong>State:</strong> ${COMPANY_INFO.state} (${COMPANY_INFO.state_code})<br>
          <strong>Mobile:</strong> ${COMPANY_INFO.phone} &nbsp;|&nbsp; <strong>Email:</strong> ${COMPANY_INFO.email}
        </div>
      </div>
    </div>

    <!-- TITLE BANNER -->
    <div class="title-banner">
      ${isTaxInvoice ? 'TAX INVOICE' : 'BILL OF SUPPLY'}
    </div>
    <div class="copy-strip">
      ORIGINAL FOR RECIPIENT / DUPLICATE FOR SUPPLIER
    </div>

    <!-- BILL TO & DISPATCH DETAILS -->
    <div class="party-dispatch-box">
      <div class="party-col">
        <div class="section-label">Bill To (Consignee):</div>
        <div class="buyer-name">${invoice.customer_name || 'N/A'}</div>
        <div class="party-text">
          ${invoice.customer_address || 'Address not provided'}<br>
          <strong>GSTIN:</strong> ${invoice.customer_gstin || 'Not Registered'}<br>
          <strong>State:</strong> ${buyerStateDisplay}
        </div>
      </div>
      <div class="dispatch-col">
        <table class="dispatch-table">
          <tr>
            <td class="d-label">Invoice No:</td>
            <td class="d-val">${invoice.series ? invoice.series + '/' : ''}${invoice.number || ''}</td>
          </tr>
          <tr>
            <td class="d-label">Date:</td>
            <td class="d-val">${formattedDate}</td>
          </tr>
          <tr>
            <td class="d-label">Truck No:</td>
            <td class="d-val">${invoice.truck_no || 'N/A'}</td>
          </tr>
          <tr>
            <td class="d-label">Payment:</td>
            <td class="d-val">${invoice.cash_credit || 'Credit'} ${invoice.cash_credit === 'Cash' ? '' : '(30 Days)'}</td>
          </tr>
          <tr>
            <td class="d-label">Place of Supply:</td>
            <td class="d-val">${buyerStateDisplay}</td>
          </tr>
        </table>
      </div>
    </div>

    <!-- MAIN ITEMS TABLE -->
    <table class="items-table">
      <thead>
        <tr>
          <th style="width: 7%;">S.No</th>
          <th style="width: 11%;">HSN</th>
          <th style="width: 38%;">DESCRIPTION</th>
          <th style="width: 10%;">QTY</th>
          <th style="width: 9%;">UNIT</th>
          <th style="width: 11%;">RATE (&#8377;)</th>
          <th style="width: 14%;">AMOUNT (&#8377;)</th>
        </tr>
      </thead>
      <tbody>
        ${(lines || []).map((line, index) => `
          <tr>
            <td class="text-center">${index + 1}</td>
            <td class="text-center">${line.hsn_code || '-'}</td>
            <td class="text-left fw-bold">${line.description || '-'}</td>
            <td class="text-right">${Number(line.qty || 0).toLocaleString('en-IN')}</td>
            <td class="text-center">${line.unit || '-'}</td>
            <td class="text-right">${formatINR(line.rate)}</td>
            <td class="text-right fw-bold">${formatINR(line.amount)}</td>
          </tr>
        `).join('')}
        ${Array(emptyRowCount).fill(0).map(() => `
          <tr>
            <td>&nbsp;</td>
            <td></td>
            <td></td>
            <td></td>
            <td></td>
            <td></td>
            <td></td>
          </tr>
        `).join('')}
      </tbody>
    </table>

    <!-- LOWER SECTION: HSN SUMMARY + TOTALS -->
    <div class="lower-grid">
      <div>
        ${isTaxInvoice && hsnSummary.rows.length > 0 ? `
          <div class="hsn-box-title">HSN-Wise Tax Summary</div>
          <table class="hsn-table">
            <thead>
              <tr>
                <th>HSN / SAC</th>
                <th>Taxable Value</th>
                ${isIntraState ? `
                  <th>CGST</th>
                  <th>SGST</th>
                ` : `
                  <th>IGST</th>
                `}
                <th>Total Tax</th>
              </tr>
            </thead>
            <tbody>
              ${hsnSummary.rows.map(row => `
                <tr>
                  <td class="hsn-code-cell">${row.hsn_code}</td>
                  <td>&#8377;${formatINR(row.taxable_value)}</td>
                  ${isIntraState ? `
                    <td>&#8377;${formatINR(row.cgst)} <span style="font-size:8.5px;color:#57534e;">(${row.gst_rate / 2}%)</span></td>
                    <td>&#8377;${formatINR(row.sgst)} <span style="font-size:8.5px;color:#57534e;">(${row.gst_rate / 2}%)</span></td>
                  ` : `
                    <td>&#8377;${formatINR(row.igst)} <span style="font-size:8.5px;color:#57534e;">(${row.gst_rate}%)</span></td>
                  `}
                  <td class="fw-bold">&#8377;${formatINR(row.total_tax)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : `
          <div style="font-size: 10.5px; color: #57534e; padding: 6px 0;">
            * Bill of Supply — Exempt / Non-GST Supply
          </div>
        `}
      </div>

      <div class="totals-box">
        <table class="totals-table">
          <tr>
            <td class="t-label">Taxable Value:</td>
            <td class="t-val">&#8377;${formatINR(totalTaxable)}</td>
          </tr>
          ${cgstAmt > 0 ? `
            <tr>
              <td class="t-label">CGST${cgstPct ? ' @' + cgstPct + '%' : ''}:</td>
              <td class="t-val">&#8377;${formatINR(cgstAmt)}</td>
            </tr>
          ` : ''}
          ${sgstAmt > 0 ? `
            <tr>
              <td class="t-label">SGST${sgstPct ? ' @' + sgstPct + '%' : ''}:</td>
              <td class="t-val">&#8377;${formatINR(sgstAmt)}</td>
            </tr>
          ` : ''}
          ${igstAmt > 0 ? `
            <tr>
              <td class="t-label">IGST${igstPct ? ' @' + igstPct + '%' : ''}:</td>
              <td class="t-val">&#8377;${formatINR(igstAmt)}</td>
            </tr>
          ` : ''}
          ${isTaxInvoice ? `
            <tr class="tax-subtotal">
              <td class="t-label">Total Tax:</td>
              <td class="t-val">&#8377;${formatINR(totalTax)}</td>
            </tr>
          ` : ''}
          ${roundOff !== 0 ? `
            <tr>
              <td class="t-label">Round Off:</td>
              <td class="t-val">${roundOff > 0 ? '+' : ''}&#8377;${formatINR(roundOff)}</td>
            </tr>
          ` : ''}
          <tr class="grand-total-row">
            <td class="t-label">GRAND TOTAL:</td>
            <td class="t-val">&#8377;${formatINR(grandTotal)}</td>
          </tr>
        </table>
        <div class="words-box">
          <div class="words-label">Amount in Words:</div>
          <div>${numberToWordsIndian(grandTotal)}</div>
        </div>
      </div>
    </div>

    <!-- FOOTER: BANK DETAILS + TERMS + SIGNATURE -->
    <div class="footer-grid">
      <div class="footer-left">
        <div class="bank-block">
          <div class="footer-block-title">Bank Details</div>
          <strong>Bank:</strong> ${COMPANY_INFO.bank.name} &nbsp;|&nbsp; <strong>Branch:</strong> ${COMPANY_INFO.bank.branch}<br>
          <strong>A/c No:</strong> ${COMPANY_INFO.bank.account} &nbsp;|&nbsp; <strong>IFSC:</strong> ${COMPANY_INFO.bank.ifsc}
        </div>
        <div class="terms-block">
          <div class="footer-block-title">Terms &amp; Conditions</div>
          1. Payment due within 30 days from invoice date.<br>
          2. Interest @18% p.a. will be charged on overdue amounts.<br>
          3. Goods once sold will not be taken back unless otherwise specified.<br>
          4. We are not responsible for shortage or damage in transit after delivery.<br>
          5. Subject to Gandhinagar jurisdiction only.<br>
          6. E-way bill mandatory as per GST rules.
        </div>
      </div>
      <div class="sign-block">
        <div>
          <div class="for-company">For ${COMPANY_INFO.name}</div>
          <div class="seal-hint">(Seal &amp; Signature)</div>
        </div>
        <div class="auth-sign">Authorised Signatory</div>
      </div>
    </div>

  </div>
</body>
</html>
  `;
}

// Print Envelope - COMP-10 Size (9.5" × 4.125")
async function printEnvelope(invoiceId) {
  try {
    const response = await fetch(`${API_BASE}/invoices/${invoiceId}/edit`);
    const data = await response.json();
    
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = 'none';
    document.body.appendChild(iframe);
    
    const iframeDoc = iframe.contentWindow.document;
    iframeDoc.open();
    iframeDoc.write(generateEnvelopeHTML(data.invoice));
    iframeDoc.close();
    
    iframe.onload = function() {
      setTimeout(() => {
        try {
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
          
          App.showMessage('✅ Envelope print dialog opened', 'success');
          
          iframe.contentWindow.onafterprint = function() {
            if (document.body.contains(iframe)) {
              document.body.removeChild(iframe);
            }
          };
          
          setTimeout(() => {
            if (document.body.contains(iframe)) {
              document.body.removeChild(iframe);
            }
          }, 1500);
          
        } catch (error) {
          console.error('Print error:', error);
          App.showMessage('Print failed - please try again', 'error');
          if (document.body.contains(iframe)) {
            document.body.removeChild(iframe);
          }
        }
      }, 500);
    };
    
  } catch (error) {
    console.error('Envelope print error:', error);
    App.showMessage('Failed to generate envelope', 'error');
  }
}

// Generate Envelope HTML - COMP-10 Format
function generateEnvelopeHTML(invoice) {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Envelope - ${invoice.customer_name}</title>
  <style>
    * { 
      margin: 0; 
      padding: 0; 
      box-sizing: border-box; 
    }
    
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      background: white;
      padding: 0;
      margin: 0;
    }
    
    /* COMP-10 Envelope Size: 9.5" × 4.125" */
    .envelope-container {
      width: 9.5in;
      height: 4.125in;
      position: relative;
      background: white;
      padding: 0.25in;
      margin: 0 auto;
    }
    
    .return-address {
      position: absolute;
      top: 0.25in;
      left: 0.3in;
      width: 2.5in;
    }
    
    .return-logo {
      max-width: 190px;
      max-height: 85px;
      object-fit: contain;
      display: block;
    }
    
    .recipient-address {
      position: absolute;
      top: 1.45in;
      left: 4.3in;
      width: 4.7in;
      padding: 15px;
      background: white;
    }
    
    .recipient-label {
      font-size: 11px;
      color: #4a2e1b;
      text-transform: uppercase;
      letter-spacing: 1px;
      margin-bottom: 6px;
      font-weight: bold;
    }
    
    .recipient-name {
      font-size: 18px;
      font-weight: bold;
      color: #000;
      margin-bottom: 8px;
      line-height: 1.3;
    }
    
    .recipient-details {
      font-size: 14px;
      color: #333;
      line-height: 1.55;
    }
    
    .recipient-mobile {
      margin-top: 8px;
      font-size: 14px;
      font-weight: 600;
      color: #3b5e2b;
    }
    
    @media print {
      body { 
        margin: 0; 
        padding: 0;
        background: white;
      }
      
      .envelope-container { 
        box-shadow: none;
        page-break-after: always;
      }
    }
    
    @page {
      size: 9.5in 4.125in landscape;
      margin: 0;
    }
  </style>
</head>
<body>
  <div class="envelope-container">
    
    <div class="return-address">
      <img src="${COMPANY_INFO.logo}" alt="Company Logo" class="return-logo" onerror="this.style.display='none'">
    </div>
    
    <div class="recipient-address">
      <div class="recipient-label">To:</div>
      <div class="recipient-name">${invoice.customer_name || 'Customer'}</div>
      <div class="recipient-details">
        ${invoice.customer_address || 'Address not available'}
      </div>
      ${invoice.customer_mobile ? `
        <div class="recipient-mobile">
          Mobile: ${invoice.customer_mobile}
        </div>
      ` : ''}
    </div>
    
  </div>
</body>
</html>
  `;
}
