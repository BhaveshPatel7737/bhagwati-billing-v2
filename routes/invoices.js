const express = require('express');
const router = express.Router();
const InvoiceController = require('../controllers/invoiceController');
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Specific routes FIRST
router.get('/', asyncHandler(InvoiceController.getAll));
router.get('/type/:type', asyncHandler(InvoiceController.getByType));
router.get('/next/:series', asyncHandler(InvoiceController.getNextNumber));
router.get('/:id/edit', asyncHandler(InvoiceController.getById));
router.get('/edit/:id', asyncHandler(InvoiceController.getById));
router.get('/:id', asyncHandler(InvoiceController.getById));
router.post('/', asyncHandler(InvoiceController.create));
router.put('/:id', asyncHandler(InvoiceController.update));
router.delete('/:id', asyncHandler(InvoiceController.delete));

module.exports = router;
