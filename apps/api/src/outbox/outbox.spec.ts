import { retryDelayMs } from './outbox';

describe('Outbox retry budget', () => {
  afterEach(() => jest.restoreAllMocks());

  it('bounds jitter and stops on the third failed attempt', () => {
    const random = jest.spyOn(Math, 'random').mockReturnValue(0);
    expect(retryDelayMs(1)).toBe(5000);
    expect(retryDelayMs(2)).toBe(10000);
    random.mockReturnValue(0.99999);
    expect(retryDelayMs(1)).toBe(9999);
    expect(retryDelayMs(2)).toBe(19999);
    expect(retryDelayMs(3)).toBeNull();
  });
});
