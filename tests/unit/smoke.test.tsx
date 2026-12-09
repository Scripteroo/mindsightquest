import { render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { App } from '../../src/ui/app/App';

describe('App (smoke)', () => {
  it('renders the MindSightQuest heading', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'MindSightQuest' })).toBeInTheDocument();
  });
});
