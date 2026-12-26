(() => {
  const canvas = document.querySelector(".hero canvas");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const ocean = new Image();
  const start = () => {
    if (reduced.matches || ocean.src) return;
    ocean.src = "assets/ocean.webp";
  };

  ocean.onload = () => {
    const gl = canvas.getContext("webgl", { antialias: false, depth: false });
    if (!gl) return; // The CSS background remains visible.

    const program = gl.createProgram();
    function attach(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    attach(gl.VERTEX_SHADER, `
      attribute vec2 position;
      varying vec2 uv;
      void main() {
        uv = position * vec2(0.5, -0.5) + 0.5;
        gl_Position = vec4(position, 0., 1.);
      }
    `);
    attach(gl.FRAGMENT_SHADER, `
      precision highp float;
      varying vec2 uv;
      uniform sampler2D ocean;
      uniform vec2 crop;
      uniform float t;
      // Rotate most strongly near each centre, fading into the surrounding water.
      vec2 eddy(vec2 p, vec2 centre, float radius, float angle) {
        vec2 d = p - centre;
        float turn = angle * exp(-dot(d, d) / (radius * radius));
        float c = cos(turn), s = sin(turn);
        return centre + mat2(c, s, -s, c) * d;
      }
      vec3 current(vec2 p, vec2 span, vec2 drift, float phase) {
        // Fixed directions, with centres anchored above and beside the chart.
        float age = phase - 0.5;
        vec2 q = eddy(p, (vec2(0.29, -0.39) + drift) * span, 0.25, 0.78 * age);
        q = eddy(q, (vec2(0.445, 0.06) - drift.yx) * span, 0.23, -0.84 * age);
        q = eddy(q, vec2(0.04, 0.14), 0.27, -0.56 * age);
        q = eddy(q, vec2(-0.13, -0.19), 0.26, 0.52 * age);
        vec2 aspect = vec2(1.5, 1.);
        vec2 edge = smoothstep(vec2(0.43, 0.36), vec2(0.5), abs(p / aspect));
        return texture2D(ocean, 0.5 + mix(q, p, edge) / aspect).rgb;
      }
      void main() {
        // Work in image-height units so circles stay round across screen sizes.
        vec2 span = crop * vec2(1.5, 1.);
        vec2 p = (uv - 0.5) * span;
        // Each sample wraps only while invisible. Stagger the blend across the water.
        // The blend repeats twice per phase. Vary its pace and centres over 30 seconds.
        float cycle = 6.2831853 * t / 30.0;
        vec2 drift = vec2(0.045 * sin(cycle), 0.018 * cos(cycle));
        float pace = t / 10.0 + 0.055 * sin(cycle + 3.0 * p.y);
        float phase = fract(pace + dot(p, vec2(0.32, -0.23)));
        float weight = smoothstep(0., 0.5, abs(phase - 0.5));
        vec3 a = current(p, span, drift, phase);
        vec3 b = current(p, span, drift, fract(phase + 0.5));
        gl_FragColor = vec4(mix(a, b, weight), 1.);
      }
    `);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);

    // One oversized triangle covers the viewport.
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ocean);
    } catch {
      return; // Local file previews may restrict texture uploads.
    }

    const time = gl.getUniformLocation(program, "t");
    const crop = gl.getUniformLocation(program, "crop");
    new ResizeObserver(([{ contentRect: { width, height } }]) => {
      if (!width || !height) return;
      const scale = Math.min(devicePixelRatio, ocean.width / width, ocean.height / height);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      gl.viewport(0, 0, canvas.width, canvas.height);
      const ratio = width / height * ocean.height / ocean.width;
      gl.uniform2f(crop, Math.min(1, ratio), Math.min(1, 1 / ratio));
    }).observe(canvas.parentElement);

    let visible = false, frame, last = 0, elapsed = 0;
    function draw(now) {
      frame = requestAnimationFrame(draw);
      if (now - last < 32) return;
      elapsed += Math.min(now - last, 100) / 1000;
      last = now;
      gl.uniform1f(time, elapsed);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function update() {
      cancelAnimationFrame(frame);
      canvas.hidden = reduced.matches || gl.isContextLost();
      if (visible && !canvas.hidden && !document.hidden) frame = requestAnimationFrame(draw);
    }
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    }).observe(canvas.parentElement);
    reduced.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    canvas.addEventListener("webglcontextlost", update);
  };
  reduced.addEventListener("change", start);
  start();
})();
