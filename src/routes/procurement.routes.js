import express from 'express';
import { handleCallback } from '../controllers/procurement.controller.js';

const router = express.Router();
router.post('/webhook', handleCallback);

export default router;