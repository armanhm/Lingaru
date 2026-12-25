// What a save resolves to (true: all saved), or false after `ms`: a save
// that hangs never holds up the page.
export const settleWithin = (promise, ms) =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    promise.then(
      (saved) => {
        clearTimeout(timer);
        resolve(saved);
      },
      () => {
        clearTimeout(timer);
        resolve(false);
      },
    );
  });
