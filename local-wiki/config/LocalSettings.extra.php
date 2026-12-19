
# ---- Wiki by SMS local test setup (appended by scripts/setup.sh) ----
wfLoadExtension( 'Cite' );
wfLoadExtension( 'ParserFunctions' );
$wgPFEnableStringFunctions = true;
wfLoadExtension( 'Scribunto' );
$wgScribuntoDefaultEngine = 'luastandalone';
wfLoadExtension( 'TemplateStyles' );
wfLoadExtension( 'TemplateData' );
wfLoadExtension( 'TextExtracts' );
wfLoadExtension( 'VisualEditor' );   # brings the Parsoid REST endpoints
$wgVisualEditorEnableWikitext = true;

# API and bot access for the SMS service
$wgEnableAPI = true;
$wgEnableBotPasswords = true;

# Local testing only
$wgShowExceptionDetails = true;
$wgRateLimits = [];
$wgJobRunRate = 1;
