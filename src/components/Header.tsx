import { Link } from '@tanstack/react-router';

const navItems = [
  { to: '/', label: 'Home' },
  { to: '/about', label: 'About' },
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/login', label: 'Login' },
];

type HeaderProps = {
  isDev?: boolean;
};

export function Header({ isDev = import.meta.env.DEV }: HeaderProps = {}) {
  return (
    <header className="border-b border-black/10 bg-white/80 backdrop-blur">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-4">
        <div className="flex items-center gap-2">
          <Link
            to="/"
            className="text-sm font-semibold uppercase tracking-[0.2em] text-slate-700"
          >
            TanStack Start
          </Link>
          {/* Matches the Xcode-blue (#147EFB) dev favicon so local tabs aren't mistaken for production. */}
          {isDev ? (
            <span className="inline-flex items-center rounded-full bg-[#147EFB] px-2 py-0.5 text-[10px] font-semibold uppercase leading-4 tracking-wider text-white">
              DEV
            </span>
          ) : null}
        </div>
        <nav className="flex items-center gap-4 text-sm font-medium text-slate-600">
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="rounded-full px-3 py-1.5 transition hover:bg-slate-100 hover:text-slate-900"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
