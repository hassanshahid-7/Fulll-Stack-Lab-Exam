/** Reads a command file: an array or {commands:[...]}; "observedVersion"/"outcome" are accepted aliases. */
import { readFileSync } from 'node:fs';
export interface FileCommand {
  key: string;
  version: number;
  action: string;
  score?: string;
  target?: number[];
  stall?: number;
}
export function readCommands(path: string): FileCommand[] {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  return (Array.isArray(raw) ? raw : raw.commands).map((c: any) => {
    const out: FileCommand = { key: c.key, version: c.version ?? c.observedVersion, action: c.action };
    if (c.score !== undefined) out.score = c.score;
    if (c.target !== undefined) out.target = c.target;
    if (c.stall !== undefined || c.outcome !== undefined) out.stall = c.stall ?? c.outcome;
    return out;
  });
}
