export const env = (name: string, fallback?: string): string => {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`missing environment variable ${name}`);
  return v;
};
export const INSTANCE = process.env.INSTANCE_ID ?? 'api';
export const RELEASE = process.env.RELEASE_ID ?? 'dev';
