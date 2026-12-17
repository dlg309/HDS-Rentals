declare module 'virtual:hds-demo-bundles' {
  /** Base64 of the gzipped PGlite filesystem bundle. */
  export const fsBundleGz: string;
  /** Base64 of the btree_gist extension tarball (already gzipped). */
  export const btreeGistTarGz: string;
}
