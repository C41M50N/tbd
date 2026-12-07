import { Button, type ButtonProps } from '@/components/Button';
import { useSignOut } from '@/features/auth/use-sign-out';

export type SignOutButtonProps = {
  variant?: ButtonProps['variant'];
  className?: string;
  buttonClassName?: string;
};

export function SignOutButton({
  variant = 'outline',
  className,
  buttonClassName,
}: SignOutButtonProps) {
  const { isPending, errorMessage, signOut } = useSignOut();

  return (
    <div className={className}>
      <Button
        variant={variant}
        className={buttonClassName}
        onClick={signOut}
        disabled={isPending}
        aria-busy={isPending}
      >
        {isPending ? 'Signing out...' : 'Sign out'}
      </Button>
      {errorMessage ? (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
