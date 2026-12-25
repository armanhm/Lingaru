import { useEffect, useLayoutEffect, useState } from "react";
import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const busy = (ms) => {
  const end = performance.now() + ms;
  while (performance.now() < end);
};

// A page that shows its content after a request and then runs an effect, on a
// machine that is slow just between the two.
function Page({ request, onShown }) {
  const [text, setText] = useState(null);
  useEffect(() => {
    request.then(setText);
  }, [request]);
  useLayoutEffect(() => {
    if (!text) return;
    (async () => {
      for (let i = 0; i < 200; i += 1) await null;
      busy(5);
    })();
  }, [text]);
  useEffect(() => {
    if (text) onShown(text);
  }, [text, onShown]);
  return <p>{text}</p>;
}

it("an awaited element has run its effects, also on a slow machine", async () => {
  for (let i = 0; i < 20; i += 1) {
    const onShown = vi.fn();
    const { unmount } = render(
      <Page request={new Promise((resolve) => setTimeout(resolve, 5, "Bonjour"))} onShown={onShown} />,
    );
    await screen.findByText("Bonjour");
    expect(onShown).toHaveBeenCalledTimes(1);
    unmount();
  }
});
