import strict from '@nomercy-entertainment/strict-typescript';

// scripts/ and proof/ are plain Node tooling, not product code.
export default [{ ignores: ['dist/**', '.dev/**', 'scripts/**', 'proof/**'] }, ...strict()];
