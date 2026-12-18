import { Label } from '@/components/ui/label';
import { useUiStore } from '@/stores/ui-store';
import { useCategories } from '../api';
import { productMessages } from '../messages';
import { selectClass } from '@/components/field-styles';

/**
 * US5: a category picker. `mode="field"` labels it for a form and offers
 * "none"; `mode="filter"` offers "all categories". It renders nothing until
 * the store has a category.
 */
export function CategorySelect({
  value,
  onChange,
  mode,
}: {
  value: string;
  onChange: (id: string) => void;
  mode: 'field' | 'filter';
}) {
  const locale = useUiStore((state) => state.locale);
  const t = productMessages(locale);
  const categories = useCategories();
  if (!categories.data?.length) return null;

  const select = (
    <select
      id={mode === 'field' ? 'categoryId' : undefined}
      aria-label={mode === 'filter' ? t.list.category : undefined}
      className={selectClass}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">
        {mode === 'field' ? t.common.none : t.list.allCategories}
      </option>
      {categories.data.map((category) => (
        <option key={category.id} value={category.id}>
          {category.name}
          {category.status === 'Hidden' ? ` (${t.common.hidden})` : ''}
        </option>
      ))}
    </select>
  );
  if (mode === 'filter') return select;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="categoryId">{t.form.category}</Label>
      {select}
    </div>
  );
}
