export type DocumentFaviconLink =
  | {
      rel: 'icon';
      type: 'image/svg+xml';
      href: '/favicon-dev.svg';
    }
  | {
      rel: 'icon';
      type: 'image/x-icon';
      href: '/favicon.ico';
    };

export type DocumentCues = {
  title: string;
  favicon: DocumentFaviconLink;
};

/**
 * Returns the document title and favicon link for the active build environment.
 * The development build gets a `(DEV)` title and an Xcode-blue favicon so local
 * tabs are not mistaken for production.
 */
export function getDocumentCues(isDev = import.meta.env.DEV): DocumentCues {
  return {
    title: isDev ? 'TanStack Start Starter (DEV)' : 'TanStack Start Starter',
    favicon: isDev
      ? {
          rel: 'icon',
          type: 'image/svg+xml',
          href: '/favicon-dev.svg',
        }
      : {
          rel: 'icon',
          type: 'image/x-icon',
          href: '/favicon.ico',
        },
  };
}
