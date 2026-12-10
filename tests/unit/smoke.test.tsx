import { screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../support/app';

describe('App (smoke)', () => {
  it('renders the MindSightQuest heading', () => {
    renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'MindSightQuest' })).toBeInTheDocument();
  });
});
