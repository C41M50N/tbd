import { Link, createFileRoute } from '@tanstack/react-router';

import { Button } from '@/components/Button';
import { getSession } from '@/features/auth/session';
import { SignOutButton } from '@/features/auth/SignOutButton';

export const Route = createFileRoute('/')({
  beforeLoad: async () => {
    const session = await getSession();

    return { session };
  },
  component: App,
});

function App() {
  const { session } = Route.useRouteContext();

  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-12 sm:px-8">
      {session ? (
        <SignOutButton variant="default" buttonClassName="inline-flex" />
      ) : (
        <Link to="/login">
          <Button className="inline-flex">Sign In</Button>
        </Link>
      )}
    </main>
  );
}
