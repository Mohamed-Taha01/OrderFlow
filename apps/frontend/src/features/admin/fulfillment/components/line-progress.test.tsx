import { lineActions, type LineProgressView, type PermissionKey } from '@orderflow/shared';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '@/test/render';
import { answerInTurn, ME, ORDER_ID, OTHER, result, sent, view } from '../test-preparation';
import { LineProgress } from './line-progress';

afterEach(() => vi.unstubAllGlobals());

const AT = '2026-12-19T09:00:00.000Z';
const step: LineProgressView = { by: { email: 'colleague@example.com' }, at: AT };

/** The buttons a member gets on a picked Open line, as the page computes them. */
function allowed(
  permissions: PermissionKey[],
  { reviewed = false, preparer = ME, mustDiffer = false } = {},
) {
  return lineActions(
    { orderStatus: 'InFulfillment', preparerId: preparer, depositStatus: 'NotRequested' },
    {
      lineStatus: 'Open',
      picked: true,
      reviewed,
      packed: false,
      caseStatus: null,
      otherActiveLines: 0,
    },
    ME,
    permissions,
    mustDiffer,
  );
}

function open({
  review = null,
  packing = null,
  actions = allowed(['fulfillment.review', 'fulfillment.pack']),
  differentReviewer = false,
  locale,
}: {
  review?: LineProgressView | null;
  packing?: LineProgressView | null;
  actions?: ReadonlySet<string>;
  differentReviewer?: boolean;
  locale?: 'ar' | 'en';
} = {}) {
  return renderPage(
    <LineProgress
      orderId={ORDER_ID}
      lineId="l1"
      review={review}
      packing={packing}
      canReview={actions.has('review')}
      canPack={actions.has('pack')}
      differentReviewer={differentReviewer}
    />,
    { path: '/progress', locale },
  );
}

const reviewButton = () => screen.queryByRole('button', { name: 'مراجعة: سليم' });
const packButton = () => screen.queryByRole('button', { name: 'تغليف' });

describe('LineProgress (specs/009-fulfillment-close US2, US3)', () => {
  it('offers review by lineActions and sends it with an empty body', async () => {
    const fetch = answerInTurn([200, result('reviewed', view())]);
    open();
    expect(screen.getByText('لم يُراجع بعد')).toBeInTheDocument();
    expect(packButton()).toBeNull();

    await userEvent.click(reviewButton()!);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(sent(fetch, 0)).toEqual({
      method: 'POST',
      url: `/api/admin/fulfillment/orders/${ORDER_ID}/lines/l1/review`,
      body: {},
    });
  });

  it('hides review from a member without the box, and from the preparer when the store wants another reviewer', () => {
    const first = open({ actions: allowed(['fulfillment.pick']) });
    expect(reviewButton()).toBeNull();
    first.unmount();

    open({ actions: allowed(['fulfillment.review'], { mustDiffer: true }), differentReviewer: true });
    expect(reviewButton()).toBeNull();
    expect(screen.getByText('هذا المتجر يطلب مراجعًا غير المجهِّز.')).toBeInTheDocument();
  });

  it('lets a colleague review when the store wants another reviewer', () => {
    open({ actions: allowed(['fulfillment.review'], { preparer: OTHER, mustDiffer: true }) });
    expect(reviewButton()).toBeInTheDocument();
  });

  it('shows the reviewer and the time, then offers packing', async () => {
    const fetch = answerInTurn([200, result('packed', view())]);
    open({ review: step, actions: allowed(['fulfillment.review', 'fulfillment.pack'], { reviewed: true }) });
    expect(screen.getByText('رُوجع')).toBeInTheDocument();
    expect(screen.getByText('colleague@example.com', { exact: false })).toBeInTheDocument();
    expect(reviewButton()).toBeNull();

    await userEvent.click(packButton()!);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(sent(fetch, 0).url).toBe(`/api/admin/fulfillment/orders/${ORDER_ID}/lines/l1/pack`);
  });

  it('shows the packed state with no buttons', () => {
    open({ review: step, packing: step, actions: new Set() });
    expect(screen.getByText('غُلّف')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows the server refusal for a preparer who reviews', async () => {
    answerInTurn([409, { code: 'reviewer_is_preparer', message: 'x' }]);
    open();
    await userEvent.click(reviewButton()!);
    expect(await screen.findByRole('alert')).toHaveTextContent('هذا المتجر يطلب مراجعًا غير المجهِّز');
  });

  it('reads in English', () => {
    open({ locale: 'en' });
    expect(screen.getByRole('button', { name: 'Review: passed' })).toBeInTheDocument();
  });
});
