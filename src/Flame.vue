<template>
  <svg class="stp-flame" viewBox="0 0 170 170" aria-hidden="true">
    <g stroke="#3a2212" stroke-width="15" stroke-linecap="round">
      <line x1="32" y1="152" x2="138" y2="134" />
      <line x1="34" y1="134" x2="138" y2="153" />
    </g>
    <path
      fill="#e2571c"
      d="M85 8C98 46 134 66 128 108C125 134 106 146 85 146C62 146 42 132 42 106C42 78 74 58 85 8Z"
    />
    <path
      fill="#f99a2c"
      d="M88 48C94 74 114 84 111 114C109 134 99 144 85 144C69 144 58 132 59 114C60 92 82 82 88 48Z"
    />
    <path
      fill="#ffe39a"
      d="M85 88C89 102 99 108 98 124C97 137 92 143 85 143C76 143 71 136 72 124C73 110 82 104 85 88Z"
    />
  </svg>
</template>

<style>
.stp-flame {
  position: absolute;
  top: 392px;
  left: calc(50% - 85px);
  width: 170px;
  height: 170px;
  pointer-events: none;
}

.stp-flame path {
  transform-origin: 85px 146px;
  animation: stp-flame 1.1s ease-in-out infinite alternate;
}

.stp-flame path:nth-of-type(2) {
  animation-duration: 0.8s;
}

.stp-flame path:nth-of-type(3) {
  animation-duration: 0.6s;
}

@keyframes stp-flame {
  to {
    transform: scale(0.93, 1.09) skewX(3deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .stp-flame path {
    animation: none;
  }
}
</style>
