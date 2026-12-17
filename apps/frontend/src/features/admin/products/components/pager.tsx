import { Button } from '@/components/ui/button';

/** Previous and next for a paged list; hidden when everything fits on one page. */
export function Pager({
  page,
  pages,
  onPage,
  labels,
}: {
  page: number;
  pages: number;
  onPage: (page: number) => void;
  labels: {
    previous: string;
    next: string;
    page: (page: number, pages: number) => string;
  };
}) {
  if (pages <= 1) return null;
  return (
    <nav
      className="flex items-center justify-between gap-2"
      aria-label={labels.page(page, pages)}
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        {labels.previous}
      </Button>
      <span className="text-sm text-muted-foreground">
        {labels.page(page, pages)}
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
      >
        {labels.next}
      </Button>
    </nav>
  );
}
