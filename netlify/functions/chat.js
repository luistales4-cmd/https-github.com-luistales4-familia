import handler from '../../api/chat.js';
import adapter from './adapter.js';

export default async (request, context) => {
  return adapter(request, context, handler);
};
