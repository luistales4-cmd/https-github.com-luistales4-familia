import handler from '../../api/investments.js';
import adapter from './adapter.js';

export default async (request, context) => {
  return adapter(request, context, handler);
};
