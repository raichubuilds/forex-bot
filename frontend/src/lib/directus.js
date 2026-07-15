import { createDirectus, rest, authentication } from '@directus/sdk';

const DIRECTUS_URL = 'http://localhost:8055';

const localStore = {
  get: async () => {
    const val = localStorage.getItem('directus_token');
    return val ? JSON.parse(val) : null;
  },
  set: async (val) => {
    if (val) localStorage.setItem('directus_token', JSON.stringify(val));
    else localStorage.removeItem('directus_token');
  }
};

export const directus = createDirectus(DIRECTUS_URL)
  .with(authentication('json', { storage: localStore }))
  .with(rest());


