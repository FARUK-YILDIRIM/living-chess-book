import path from 'node:path';

const VERSION = '2.0.16';

/**
 * What npm holds for each system the desktop app is made for. The version and the checksums are those of
 * package-lock.json, which a test compares. The size is the archive's, as npm gives it.
 */
const ARCHIVES: Record<string, { bytes: number; integrity: string }> = {
  'darwin-arm64': { bytes: 107_025_410, integrity: 'sha512-u4HI+WyZCZh80S/hYpiTzsBZ0yzkjFEz2vhLcCJIYHVZDcJ8QkMmEFlCFnBT5byGc0VctrPBr9wzc3pGBpv4nQ==' },
  'darwin-x64': { bytes: 118_635_289, integrity: 'sha512-yStb+HwFXHv8p9zAQVKC0wd4syI/7MeKbwxqYUeDffP1wTIN95Q7STb7nJoD3YMsqwPKH+tvEpSIr1H2PrDssQ==' },
  'linux-x64': { bytes: 108_587_352, integrity: 'sha512-GOMrPzcwbcKgehRsRuCJXEU1YnMLvYC2RWq9ZYOFnXg2kur0cAkv2uH8a6jRvnOy9Ot3qXiima+gkloNUDARXw==' },
  'win32-x64': { bytes: 97_117_897, integrity: 'sha512-ulFSaRYoaG9iyr80msxvPCkKej4k70KT1eIhuwKYMxiX9RDHI4RaK/M4Wb+JGJVAXOiSZItGe01/+1qYnMevsw==' },
};

/** The package that holds GitHub's program for one system. */
export interface ProgramPackage {
  /** Such as `win32-x64`. */
  platform: string;
  version: string;
  url: string;
  /** Its page at npm, for a reader who wants to see it first. */
  page: string;
  bytes: number;
  integrity: string;
}

/** Null for a system that GitHub, or this app, has nothing for. */
export function packageFor(platform: string): ProgramPackage | null {
  const archive = ARCHIVES[platform];
  if (!archive) return null;
  const name = `copilot-sdk-${platform}`;
  return {
    platform,
    version: VERSION,
    url: `https://registry.npmjs.org/@microsoft/${name}/-/${name}-${VERSION}.tgz`,
    page: `https://www.npmjs.com/package/@microsoft/${name}/v/${VERSION}`,
    ...archive,
  };
}

/** Where the program is in its package. */
export function programFile(platform: string): string {
  return path.join('prebuilds', platform, platform.startsWith('win32') ? 'copilot-runtime.exe' : 'copilot-runtime');
}
