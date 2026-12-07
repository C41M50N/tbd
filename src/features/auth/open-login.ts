function handlePageShow(event: PageTransitionEvent) {
  if (event.persisted) {
    window.location.reload();
  }
}

/**
 * Reloads the document if the browser restores it from bfcache, so pressing Back
 * after signing out in another document or tab cannot reveal stale account UI.
 */
export function installBfcacheReloadGuard() {
  window.addEventListener('pageshow', handlePageShow);

  return () => {
    window.removeEventListener('pageshow', handlePageShow);
  };
}

/**
 * Opens the login page as a new document, so nothing from the account stays in
 * memory. A request still in flight can't bring any of it back.
 */
export function openLogin() {
  // Back can show this page again from the browser's cache. Loading it again needs a session.
  window.addEventListener('pageshow', handlePageShow);
  window.location.replace('/login');
}
