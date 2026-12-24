// Публичный интерфейс mdBook-интеграции main-процесса.
//
// Используется из index.ts / IPC-обработчиков:
//   const mdbook = await resolveMdbook(settings.mdbookPath)
//   const outcome = await buildBook({ bookRoot, exe: mdbook.path })
//   const preview = new PreviewService({ bookRoot, srcDir, mdbook, listPages, onUpdate })

export {
  resolveMdbook,
  toMdBookInfo,
  getVersion,
  parseVersionOutput,
  clearVersionCache,
  type MdBookResolution,
  type ResolveMdbookOptions
} from './locate'

export {
  parseBuildLog,
  isBuildFailure,
  hasErrorSeverity,
  formatBuildErrors,
  describeExitCode,
  MDBOOK_EXIT,
  type ParsedBuildError,
  type BuildLogSeverity
} from './errors'

export {
  buildBook,
  buildPreview,
  isUnsafePreviewDest,
  type BuildBookOptions,
  type BuildPreviewOptions,
  type BuildResult
} from './build'

export {
  PreviewService,
  PREVIEW_DIR_NAME,
  normalizePageRel,
  pageToPreviewPath,
  buildPreviewUrl,
  previewUrlForPath,
  mimeTypeForPath,
  resolvePreviewRequestPath,
  type PreviewServiceOptions,
  type PreviewPageRef,
  type PreviewMdbook
} from './preview'

export {
  parseSummaryPagePaths,
  readSummaryPages,
  findMissingPages,
  type SummaryPage
} from './summary-pages'
