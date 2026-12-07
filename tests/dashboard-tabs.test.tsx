/**
 * Dashboard tabs rendered for real (jsdom, demo data): behaviour that lives
 * in the view layer and that the browser smoke test cannot pin precisely.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { WebsitesTab } from '../src/dashboard/tabs/WebsitesTab';
import { useAppStore } from '../src/store/useAppStore';

beforeEach(async () => {
  useAppStore.setState(useAppStore.getInitialState());
  await act(() => useAppStore.getState().init());
});

afterEach(cleanup);

describe('WebsitesTab', () => {
  it('roasts a site from its daily row', () => {
    render(<WebsitesTab />);
    const top = useAppStore.getState().today!.domains[0]!;
    const list = screen.getByRole('list');
    fireEvent.click(within(list).getAllByRole('button')[0]!);
    expect(screen.getByText(/Roast for/)).toBeInTheDocument();
    // The roast is about the site's real time today, so it never claims "no time".
    expect(document.body.textContent).not.toMatch(/no tracked time today/);
    expect(top.ms).toBeGreaterThan(0);
  });

  it('weekly and monthly rankings are not roastable — roasts speak about today', () => {
    render(<WebsitesTab />);
    fireEvent.click(within(screen.getByRole('list')).getAllByRole('button')[0]!);
    expect(screen.getByText(/Roast for/)).toBeInTheDocument();

    for (const period of ['Weekly', 'Monthly']) {
      fireEvent.click(screen.getByRole('button', { name: period }));
      // Switching hides the open roast, and rows are plain, not buttons.
      expect(screen.queryByText(/Roast for/)).not.toBeInTheDocument();
      expect(within(screen.getByRole('list')).queryAllByRole('button')).toHaveLength(0);
      expect(screen.getByText(/Roasts are about today/)).toBeInTheDocument();
    }
  });
});
