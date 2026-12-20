import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { HtmlRendererProvider } from '../HtmlRenderer';
import { HTML_CSP, htmlDocument } from '../kinds/HtmlView';
import { Surface } from '../Surface';
import { htmlDetails } from '../testing/fixtures';

describe('the html surface', () => {
  it('shows an html page only through renderHtml, sandboxed with its data', async () => {
    await render(<Surface surface={htmlDetails} />);
    expect(screen.getByText("This page can't be shown here.")).toBeTruthy();

    const renderHtml = jest.fn(() => <Text>web view</Text>);
    await render(<Surface surface={htmlDetails} renderHtml={renderHtml} />);
    expect(screen.getByText('web view')).toBeTruthy();
    const page = (renderHtml.mock.calls[0] as unknown[])[0] as { document: string; height: number; html: string };
    expect(page.height).toBe(300);
    expect(page.html).toBe('<p>Hi</p>');
    expect(page.document).toContain("default-src 'none'");
    expect(page.document).toContain('window.gentleUi={data:{"a":1}}');
    expect(page.document.endsWith('<p>Hi</p>')).toBe(true);
  });

  it('draws html pages with the renderer an HtmlRendererProvider gives; the prop wins', async () => {
    await render(
      <HtmlRendererProvider value={() => <Text>provided view</Text>}>
        <Surface surface={htmlDetails} />
      </HtmlRendererProvider>,
    );
    expect(screen.getByText('provided view')).toBeTruthy();
    await render(
      <HtmlRendererProvider value={() => <Text>provided view</Text>}>
        <Surface surface={htmlDetails} renderHtml={() => <Text>own view</Text>} />
      </HtmlRendererProvider>,
    );
    expect(screen.getByText('own view')).toBeTruthy();
    expect(screen.queryByText('provided view')).toBeNull();
  });
});

/** The page is written by an agent: its policy is the sandbox. */
describe('the html surface document', () => {
  it('lets the page reach nothing: no requests, forms, frames or base', () => {
    const directives = Object.fromEntries(
      HTML_CSP.split(';').map((part) => {
        const [name, ...values] = part.trim().split(/\s+/);
        return [name, values.join(' ')];
      }),
    );
    expect(directives['default-src']).toBe("'none'");
    // A WebView has no iframe sandbox: these are not covered by default-src.
    expect(directives['form-action']).toBe("'none'");
    expect(directives['base-uri']).toBe("'none'");
    expect(directives['connect-src']).toBe("'none'");
    expect(directives['frame-src']).toBe("'none'");
  });

  it('carries the policy before the page, which cannot take it out', () => {
    const page = '<meta http-equiv="Content-Security-Policy" content="default-src *">';
    const document = htmlDocument({ html: page } as never);
    expect(document.indexOf(HTML_CSP)).toBeGreaterThan(0);
    expect(document.indexOf(HTML_CSP)).toBeLessThan(document.indexOf(page));
  });

  it('keeps the page data inside its script', () => {
    const document = htmlDocument({ html: '', data: { s: '</script><img src=x onerror=1>' } } as never);
    expect(document.match(/<\/script>/g)).toHaveLength(1);
  });
});
