import serverless from 'serverless-http';
import { createApiApp } from '../../server/app.js';

const app = createApiApp();
const baseHandler = serverless(app);

export const handler = async (event, context) => {
  // Rewrite /.netlify/functions/api/... back to /api/... for Express router
  if (event && event.path && event.path.startsWith('/.netlify/functions/api')) {
    event.path = '/api' + event.path.slice('/.netlify/functions/api'.length);
  }
  return baseHandler(event, context);
};
