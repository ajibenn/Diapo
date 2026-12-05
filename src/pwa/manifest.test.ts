import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('PWA manifest PNG icons & preview aspect-ratio CSS', () => {
  it('provides valid PNG icons for Chrome Android WebAPK installation', () => {
    const iconPaths = [
      'public/icons/icon-192.png',
      'public/icons/icon-512.png',
      'public/icons/icon-maskable-512.png',
    ];
    for (const rel of iconPaths) {
      const buf = readFileSync(resolve(process.cwd(), rel));
      expect(buf.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    }
    const viteCfg = readFileSync(resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain('icon-192.png');
    expect(viteCfg).toContain('icon-512.png');
    expect(viteCfg).toContain('icon-maskable-512.png');
  });

  it('sizes preview-stage with container-type: size to prevent aspect distortion', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');
    expect(css).toContain('container-type: size');
  });
});
