// Boxes at known places for the distances of `redlines`: every pair a flow measures has its own
// numbers, so that a swapped axis, a swapped edge or a mixed-up pair cannot give the right label.
// All boxes are placed with absolute px inside one stage, so the distances are the differences
// of the numbers below (the stage's own place on the page does not matter).
//
//   a   x  20..120  y  20..80          b   x 170..250  y  50..140   a to b: a row, 50 apart
//   c   x  60..210  y 120..160         a to c: a column, 40 apart (the columns a and c share: 60..120)
//   d   x 300..390  y 200..270         a to d: a diagonal, 180 across and 120 down
//   p   x  20..320  y 320..480         e is inside p: insets 25 (left), 155 (right), 30 (top), 80 (bottom)
//   e   x  45..165  y 350..400
//   f   x 360.5..410.5  y 320..360     g   x 470.75..520.75  y 320..360    f to g: 60.25, written 60.3
//   t   x 490..520 (moved by a transform from 460..490)  y 210..240         d to t: 100 as it looks (70 in the layout)
//   s   a scroller, x 420..620  y 20..140, with j (x 10..70 of its content, y 10..40) and
//       k (x 110..160, y 20..50): j to k is 40 apart; scrolling moves both
//   h   x  20..60   y 600..641         i   x 100..140  y 600..641    h to i: 40 apart, on rows 600..641 (the middle is at 620.5, half a pixel)
//   tz1 x 20..70 y 700..740, tz2 x 70..120 y 700..740   tz1 to tz2: touching, 0 apart
//   fp  x 200..300 y 700..760 with fc inside (x 0..40, y 10..40 of it): insets 0, 60, 10 and 20
//   sp  x 350..450 y 700..760 with sc inside that sticks out below (x 20..60, y 20..100 of it): nothing to measure
//   txt x 560..650  y 160..190, a box with text only (double-click edits the text in place)
//   portal: a fixed box in <body>, outside the story's root
//
// Used by e2e/flows/27-redlines-*.js: copy this file into examples/radix-themes/src/screens/
// before a run and delete it afterwards.
import { createPortal } from 'react-dom';

export default { title: 'Screens/RedlinesTemp' };

const box = (
  left: number,
  top: number,
  width: number,
  height: number,
  background: string,
): React.CSSProperties => ({
  position: 'absolute',
  boxSizing: 'border-box',
  left,
  top,
  width,
  height,
  background,
});

function Screen() {
  return (
    <div id="rl-stage" style={{ position: 'relative', width: 700, height: 1300 }}>
      <div id="rl-a" style={box(20, 20, 100, 60, '#cfe8ff')} />
      <div id="rl-b" style={box(170, 50, 80, 90, '#ffe3c4')} />
      <div id="rl-c" style={box(60, 120, 150, 40, '#d8f5d0')} />
      <div id="rl-d" style={box(300, 200, 90, 70, '#f3d4f5')} />
      <div id="rl-p" style={box(20, 320, 300, 160, '#e9ecef')}>
        <div id="rl-e" style={box(25, 30, 120, 50, '#ffd6d6')} />
      </div>
      <div id="rl-f" style={box(360.5, 320, 50, 40, '#fff3bf')} />
      <div id="rl-g" style={box(470.75, 320, 50, 40, '#d0ebff')} />
      <div
        id="rl-t"
        style={{ ...box(460, 210, 30, 30, '#e5dbff'), transform: 'translateX(30px)' }}
      />
      <div id="rl-tz1" style={box(20, 700, 50, 40, '#e8f5e9')} />
      <div id="rl-tz2" style={box(70, 700, 50, 40, '#fce4ec')} />
      <div id="rl-fp" style={box(200, 700, 100, 60, '#eceff1')}>
        <div id="rl-fc" style={box(0, 10, 40, 30, '#ffcdd2')} />
      </div>
      <div id="rl-sp" style={box(350, 700, 100, 60, '#eceff1')}>
        <div id="rl-sc" style={box(20, 20, 40, 80, '#c8e6c9')} />
      </div>
      <div id="rl-h" style={box(20, 600, 40, 41, '#e7f5ff')} />
      <div id="rl-i" style={box(100, 600, 40, 41, '#fff0f6')} />
      <div id="rl-txt" style={{ ...box(560, 160, 90, 30, '#fff'), border: '1px solid #868e96' }}>
        Label
      </div>
      <div id="rl-s" style={{ ...box(420, 20, 200, 120, '#f1f3f5'), overflow: 'auto' }}>
        <div style={{ position: 'relative', width: 180, height: 500 }}>
          <div id="rl-j" style={box(10, 10, 60, 30, '#c5f6fa')} />
          <div id="rl-k" style={box(110, 20, 50, 30, '#ffec99')} />
        </div>
      </div>
      {createPortal(
        <div
          id="rl-portal"
          style={{ ...box(0, 0, 60, 40, '#b2f2bb'), position: 'fixed', left: 520, top: 420 }}
        />,
        document.body,
      )}
    </div>
  );
}

export const Default = { render: () => <Screen /> };
