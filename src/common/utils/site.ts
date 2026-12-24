// common/utils/site.ts: where the website and the agents' site live, for links in emails.
import { getAllowedOrigins } from '@/config/origins.config';

export const siteUrl = () => process.env.FRONTEND_URL ?? getAllowedOrigins()[0];

const siteOf = (part: 'agent' | 'admin'): string => {
  const url = new URL(siteUrl());
  url.host = `${part}.${url.host}`;
  return url.origin;
};

export const agentSiteUrl = () => siteOf('agent');
export const adminSiteUrl = () => siteOf('admin');
