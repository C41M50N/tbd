/**
 * Opens the login page as a new document, so nothing from the account stays in
 * memory. A request still in flight can't bring any of it back.
 */
export function openLogin() {
  // Back can show this page again from the browser's cache. Loading it again needs a session.
  window.addEventListener('pageshow', ({ persisted }) => {
    if (persisted) {
      window.location.reload();
    }
  });
  window.location.replace('/login');
}
