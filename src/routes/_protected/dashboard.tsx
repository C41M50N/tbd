import { createFileRoute } from '@tanstack/react-router';

import { SignOutButton } from '@/features/auth/SignOutButton';

export const Route = createFileRoute('/_protected/dashboard')({
  component: Dashboard,
});

function Dashboard() {
  const { user } = Route.useRouteContext();
  const displayName = user.name ?? user.email ?? 'there';

  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-12 sm:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="mb-2 text-2xl font-semibold">Dashboard</h2>
          <p className="text-base text-slate-600">Welcome, {displayName}!</p>
        </div>
        <SignOutButton className="flex flex-col sm:items-end" />
      </div>
    </main>
  );
}
