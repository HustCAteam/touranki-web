export function Landscape({ variant = 0 }: { variant?: number }) {
  return (
    <svg
      viewBox="0 0 300 140"
      className={`landscape scene-${variant}`}
      aria-hidden="true"
    >
      <circle cx="229" cy="38" r="21" fill="currentColor" opacity=".3" />
      <path
        d="M0 100 50 55 94 100 148 30 222 107 270 60 300 95V140H0Z"
        fill="currentColor"
        opacity=".1"
      />
      <path
        d="M0 117Q65 77 132 118T300 106V140H0Z"
        fill="currentColor"
        opacity=".16"
      />
      {(variant === 0 || variant === 3) && (
        <g stroke="currentColor" strokeWidth="4" fill="none" opacity=".7">
          <path d="M91 112V64M167 112V64M79 60Q129 73 180 60M86 77H172M102 88H155" />
          <path d="M116 112V91H145V112" strokeWidth="2" />
        </g>
      )}
      {(variant === 1 || variant === 5) && (
        <g fill="currentColor" opacity=".5">
          <path d="m73 112 16-57 16 57zm31 6 22-82 22 82zm43-1 16-59 18 59zm35 0 13-41 13 41z" />
        </g>
      )}
      {variant === 2 && (
        <g stroke="currentColor" fill="none" opacity=".45">
          <path d="M27 119Q80 107 142 119T284 119M78 128H247M114 135H203" />
          <path d="M80 92Q102 62 127 92M91 92V112M117 92V112" strokeWidth="2" />
        </g>
      )}
      {variant === 4 && (
        <g fill="none" stroke="currentColor" opacity=".6">
          <path
            d="M98 115V73H175V115M91 73 135 46 183 73M105 92H168M128 73V115M147 73V115"
            strokeWidth="3"
          />
        </g>
      )}
      <path
        d="M0 137Q97 115 300 137"
        stroke="currentColor"
        fill="none"
        opacity=".3"
      />
    </svg>
  );
}
export function Portrait({ index }: { index: number }) {
  return (
    <svg
      viewBox="0 0 80 90"
      className={`portrait portrait-${index}`}
      aria-hidden="true"
    >
      <circle cx="40" cy="40" r="31" fill="currentColor" opacity=".1" />
      <path
        d="M12 90Q14 63 39 64Q66 63 69 90"
        fill="currentColor"
        opacity=".7"
      />
      <path
        d="M19 62V37Q16 9 40 8Q67 7 62 39V69L47 60H31Z"
        fill="currentColor"
        opacity=".65"
      />
      <path
        d="M26 36Q26 27 41 26Q55 29 55 38L52 51Q40 65 28 50Z"
        fill="#dcc9b5"
      />
      <path
        d="M23 35Q26 12 42 17Q60 15 59 40L43 27 36 37 34 29 23 43Z"
        fill="currentColor"
      />
      <path d="M31 44h4m10 0h4" stroke="#34313d" strokeWidth="2" />
      <path d="M28 69 40 79 52 69 47 89H34Z" fill="#191c27" />
      <path
        d={
          index % 2 ? "M54 14 65 18 58 31 49 24Z" : "M21 16 12 24 24 34 28 23Z"
        }
        fill="#cabb95"
      />
    </svg>
  );
}
