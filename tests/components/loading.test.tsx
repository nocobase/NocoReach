import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Loading } from '../../client/components/loading';

describe('Loading', () => {
  it('renders one accessible loading status', async () => {
    render(<Loading label='Loading page' />);

    expect(
      await screen.findByRole('status', { name: 'Loading page' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('supports the standard fullscreen presentation', async () => {
    const { container } = render(<Loading fullscreen />);
    await screen.findByRole('status');

    expect(container.querySelector('[data-slot=loading]')).toHaveClass(
      'min-h-svh',
      'w-full',
      'bg-background',
    );
  });
});
