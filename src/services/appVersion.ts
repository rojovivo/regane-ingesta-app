import { version } from '../../package.json';
import changelogText from '../../CHANGELOG.md?raw';

export const APP_VERSION: string = version;

export interface Release {
  version: string;
  date: string;                 // 'YYYY-MM-DD'
  changes: string[];
}

/** Lee las secciones "## 1.2.3 (YYYY-MM-DD)" con sus cambios en líneas "- ..." */
export function parseChangelog(text: string): Release[] {
  const releases: Release[] = [];
  for (const line of text.split(/\r?\n/)) {
    const heading = /^## (\d+\.\d+\.\d+) \((\d{4}-\d{2}-\d{2})\)$/.exec(line);
    if (heading) {
      releases.push({ version: heading[1], date: heading[2], changes: [] });
    } else if (line.startsWith('- ')) {
      releases[releases.length - 1]?.changes.push(line.slice(2));
    }
  }
  return releases;
}

export const RELEASES = parseChangelog(changelogText);
