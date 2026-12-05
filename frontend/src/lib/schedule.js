export const scheduleAtNextLocalMidnight = (callback) => {
  let timeoutId;

  const schedule = () => {
    const now = new Date();
    const nextMidnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      0,
      0,
      2
    );

    timeoutId = window.setTimeout(() => {
      callback();
      schedule();
    }, nextMidnight.getTime() - now.getTime());
  };

  schedule();
  return () => window.clearTimeout(timeoutId);
};
