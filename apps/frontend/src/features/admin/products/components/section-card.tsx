import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { cn } from '@/lib/utils';

/**
 * A titled block of a catalog screen: an icon tile, an h2 title, a line
 * under it, optional actions at the end, and a divider above the content.
 */
export function SectionCard({
  icon: Icon,
  title,
  description,
  action,
  children,
  className,
  contentClassName,
  ...rest
}: {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
  'aria-label'?: string;
}) {
  return (
    <Card className={cn('gap-0 py-0', className)} {...rest}>
      <CardHeader className="flex items-start gap-3 border-b px-5 py-4">
        {Icon ? (
          <span
            className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
            aria-hidden
          >
            <Icon className="size-4.5" />
          </span>
        ) : null}
        <div className="grid min-w-0 flex-1 gap-0.5">
          <CardTitle>
            <h2 className="text-base font-semibold">{title}</h2>
          </CardTitle>
          {description ? (
            <CardDescription className="text-[0.8125rem]">
              {description}
            </CardDescription>
          ) : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </CardHeader>
      <CardContent className={cn('px-5 py-5', contentClassName)}>
        {children}
      </CardContent>
    </Card>
  );
}
