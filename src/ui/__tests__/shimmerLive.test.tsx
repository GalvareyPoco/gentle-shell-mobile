import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { ShimmerText } from '../motion';

const color = () => (StyleSheet.flatten(screen.getByText('hi').props.style) as { color: string }).color;

// A moving shimmer reads its colors from shared values on the UI thread; Jest's Reanimated mock
// does not rerun animated styles, so only the still path is observable here.
describe('ShimmerText under a live theme change', () => {
  it('a still shimmer follows a new color', async () => {
    const r = await render(
      <ShimmerText active={false} color="#333333" highlight="#dddddd">
        hi
      </ShimmerText>,
    );
    expect(color()).toBe('#333333');
    await r.rerender(
      <ShimmerText active={false} color="#444444" highlight="#dddddd">
        hi
      </ShimmerText>,
    );
    expect(color()).toBe('#444444');
  });
});
