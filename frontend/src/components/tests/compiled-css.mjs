import { join } from 'node:path';
import tailwind from '@tailwindcss/postcss';
import postcss from 'postcss';

const frontend = join(import.meta.dir, '../../..');

/** The panel's real stylesheet, compiled as in the build, for assertions that depend on layout. */
export async function compiledCss() {
  const from = join(frontend, 'src/app/globals.css');
  const { css } = await postcss([tailwind({ base: frontend })]).process(
    await Bun.file(from).text(),
    { from },
  );
  return css;
}
