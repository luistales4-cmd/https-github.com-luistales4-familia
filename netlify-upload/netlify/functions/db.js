import handler from '../../api/db.js';
import adapter from './adapter.js';

export default async (request, context) => {
  return adapter(request, context, handler);
};
