/**
 * Dashboard tabs rendered for real (jsdom, demo data): behaviour that lives
 * in the view layer and that the browser smoke test cannot pin precisely.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { WebsitesTab } from '../src/dashboard/tabs/WebsitesTab';
import { SettingsTab } from '../src/dashboard/tabs/SettingsTab';
import { HourHeatmap, cellAlpha } from '../src/components/heatmap';
import { buildExportBundle } from '../src/core/transfer';
import { buildDemoData } from '../src/store/demoData';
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

  it('the period switcher says which period is selected', () => {
    render(<WebsitesTab />);
    const group = screen.getByRole('group', { name: 'Period' });
    expect(within(group).getByRole('button', { name: 'Daily' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(group).getByRole('button', { name: 'Weekly' }));
    expect(within(group).getByRole('button', { name: 'Weekly' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByRole('button', { name: 'Daily' })).toHaveAttribute('aria-pressed', 'false');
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

describe('hour-by-hour heatmap (Insights)', () => {
  it('draws 7 × 24 cells and names the busiest hour for screen readers', () => {
    const { rhythm } = useAppStore.getState();
    expect(rhythm.peak).not.toBeNull();
    render(<HourHeatmap rhythm={rhythm} />);
    const map = screen.getByRole('img', { name: /Heatmap of average browsing time/ });
    expect(map.querySelectorAll('span[title]')).toHaveLength(7 * 24);
    expect(screen.getByText(/Prime time:/)).toBeInTheDocument();
    // The busiest cell is drawn at full strength.
    const full = [...map.querySelectorAll<HTMLElement>('span[title]')].filter((cell) =>
      cell.style.backgroundColor.includes('/ 1)'),
    );
    expect(full.length).toBeGreaterThanOrEqual(1);
  });

  it('explains itself before any hourly data exists', () => {
    render(<HourHeatmap rhythm={{ grid: [], coveredDays: 0, peak: null }} />);
    expect(screen.queryByRole('img', { name: /Heatmap/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Your hourly rhythm starts today/)).toBeInTheDocument();
  });

  it('says how few days a young rhythm rests on', () => {
    const { rhythm } = useAppStore.getState();
    render(<HourHeatmap rhythm={{ ...rhythm, coveredDays: 1 }} />);
    expect(screen.getByText(/Based on 1 day so far/)).toBeInTheDocument();
  });

  it('cell strength is zero for empty hours and full at the peak', () => {
    expect(cellAlpha(0, 100)).toBe(0);
    expect(cellAlpha(10, 0)).toBe(0);
    expect(cellAlpha(100, 100)).toBe(1);
    expect(cellAlpha(1, 100)).toBeGreaterThan(0.12);
    expect(cellAlpha(500, 100)).toBe(1);
  });
});

describe('SettingsTab import', () => {
  function fileInput(): HTMLInputElement {
    return document.querySelector('input[type="file"]') as HTMLInputElement;
  }

  function exportFile(): File {
    const json = JSON.stringify(buildExportBundle(buildDemoData()));
    return new File([json], 'tabah.json', { type: 'application/json' });
  }

  it('clears the picker after every pick, so the same file can be picked again', async () => {
    render(<SettingsTab />);
    const input = fileInput();
    fireEvent.change(input, { target: { files: [exportFile()] } });
    await waitFor(() => expect(screen.getByText(/Valid TABAH! export found/)).toBeInTheDocument());
    // Regression: the input kept the file, and browsers fire no change event
    // for the same file twice — re-picking after Cancel did nothing.
    expect(input.value).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/Valid TABAH! export found/)).not.toBeInTheDocument();
    fireEvent.change(input, { target: { files: [exportFile()] } });
    await waitFor(() => expect(screen.getByText(/Valid TABAH! export found/)).toBeInTheDocument());
  });

  it.each(['success', 'error'])(
    'ignores a slow first read after a new file wins (%s)',
    async (outcome) => {
      render(<SettingsTab />);
      let finish!: (data: string) => void;
      let fail!: (error: Error) => void;
      let started!: () => void;
      const reading = new Promise<void>((resolve) => {
        started = resolve;
      });
      const slow = exportFile();
      slow.text = () =>
        new Promise((resolve, reject) => {
          finish = resolve;
          fail = reject;
          started();
        });
      fireEvent.change(fileInput(), { target: { files: [slow] } });
      await reading;
      fireEvent.change(fileInput(), { target: { files: [exportFile()] } });
      await screen.findByText(/Valid TABAH! export found/);
      await act(async () => {
        if (outcome === 'success') finish('not JSON');
        else fail(new Error('Read interrupted'));
      });
      expect(screen.getByText(/Valid TABAH! export found/)).toBeInTheDocument();
      expect(screen.queryByText(/could not be read/)).not.toBeInTheDocument();
    },
  );

  it('rejects oversized imports before reading the file', async () => {
    render(<SettingsTab />);
    const large = exportFile();
    Object.defineProperty(large, 'size', { value: 6 * 1024 * 1024 });
    let reads = 0;
    large.text = async () => {
      reads++;
      return '{}';
    };
    fireEvent.change(fileInput(), { target: { files: [large] } });
    expect(await screen.findByText(/File is too large/)).toBeInTheDocument();
    expect(reads).toBe(0);
  });

  it('returns to merge mode when the user previews a different file', async () => {
    render(<SettingsTab />);
    fireEvent.change(fileInput(), { target: { files: [exportFile()] } });
    await screen.findByText(/Valid TABAH! export found/);
    const mode = screen.getByRole('combobox', { name: /import mode/i });
    fireEvent.change(mode, { target: { value: 'replace' } });
    expect(mode).toHaveValue('replace');
    fireEvent.change(fileInput(), { target: { files: [exportFile()] } });
    await screen.findByText(/Valid TABAH! export found/);
    expect(screen.getByRole('combobox', { name: /import mode/i })).toHaveValue('merge');
  });

  it('a file that cannot be read says so instead of failing silently', async () => {
    render(<SettingsTab />);
    const unreadable = exportFile();
    unreadable.text = () => Promise.reject(new Error('NotReadableError'));
    fireEvent.change(fileInput(), { target: { files: [unreadable] } });
    await waitFor(() => expect(screen.getByText(/could not be read/)).toBeInTheDocument());
  });
});
