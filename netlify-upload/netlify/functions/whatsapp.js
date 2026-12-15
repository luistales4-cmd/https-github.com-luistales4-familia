import handler from '../../api/whatsapp.js';
import adapter from './adapter.js';

export default async (request, context) => {
  return adapter(request, context, handler);
};
