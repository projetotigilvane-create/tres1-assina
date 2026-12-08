import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

import docxtopdf, { upload as docxUpload } from './docxtopdf.js';
import decryptpdf, { upload as decryptUpload } from './decryptpdf.js';
import { deleteUserByAdmin } from './deleteAccount/deleteUser.js';
import { usuarioDe } from '../tres1/trilha.js';
export const app = express();

dotenv.config({ quiet: true });
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Antes de receber o arquivo: só quem entrou na conta.
async function comSessao(req, res, next) {
  const user = await usuarioDe({ headers: req.headers }).catch(() => {});
  if (user) next();
  else res.status(401).json({ error: 'Entre na sua conta.' });
}

app.post('/docxtopdf', comSessao, docxUpload.single('file'), docxtopdf);
app.post('/decryptpdf', comSessao, decryptUpload.single('file'), decryptpdf);
app.post('/deleteuser/:userId', deleteUserByAdmin);
