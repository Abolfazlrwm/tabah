/**
 * Dashboard tabs rendered for real (jsdom, demo data): behaviour that lives
 * in the view layer and that the browser smoke test cannot pin precisely.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { WebsitesTab } from '../src/dashboard/tabs/WebsitesTab';
import { SettingsTab } from '../src/dashboard/tabs/SettingsTab';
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

  it('a file that cannot be read says so instead of failing silently', async () => {
    render(<SettingsTab />);
    const unreadable = exportFile();
    unreadable.text = () => Promise.reject(new Error('NotReadableError'));
    fireEvent.change(fileInput(), { target: { files: [unreadable] } });
    await waitFor(() => expect(screen.getByText(/could not be read/)).toBeInTheDocument());
  });
});
