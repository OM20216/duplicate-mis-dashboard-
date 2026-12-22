(function () {
  // Change this when deploying the PHP workflow engine.
  // Use same-origin "/webhook/" when dashboard is served by workflow-engine/public.
  // For local testing with engine on 127.0.0.1:8080, set to "http://127.0.0.1:8080/webhook/".
  window.WEBHOOK_BASE = window.WEBHOOK_BASE || '/webhook/';
})();
