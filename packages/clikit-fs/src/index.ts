/**
 * clikit-fs, the CliKit extension for changing files: the Draft on the disk,
 * and JSON editing that keeps a file's key order and layout. Each module is
 * also importable on its own, as `@camocado/clikit-fs/<Module>`.
 *
 * @since 1.0.0
 */

/**
 * CliKit's Draft on the disk, through Effect's `FileSystem`.
 *
 * @since 1.0.0
 */
export * as DiskDraft from "./DiskDraft.ts";

/**
 * Editing a JSON file through the Draft, keeping its key order and layout.
 *
 * @since 1.0.0
 */
export * as Json from "./Json.ts";
