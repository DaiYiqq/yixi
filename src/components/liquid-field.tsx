import { useEffect, useRef } from "react";

const VERT = `#version 300 es
layout(location=0) in vec2 a;
void main(){gl_Position=vec4(a,0.0,1.0);}`;

const FRAG = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uPointer;
uniform vec2 uSlide;
uniform int uCount;
uniform vec4 uRect[12];
uniform float uRad[12];

vec3 scene(vec2 px){
  vec2 uv=px/uRes;
  vec2 q=uv+uSlide/max(uRes,vec2(1.0))*0.55;
  float t=uTime;
  vec2 pull=(uPointer/uRes-0.5)*0.12;
  vec3 col=vec3(0.945,0.956,0.972);
  vec2 b1=vec2(0.16+sin(t*0.35)*0.05,0.20)+pull;
  col=mix(col,vec3(0.50,0.73,1.0),exp(-dot(q-b1,q-b1)*6.2));
  vec2 b2=vec2(0.88,-0.02+cos(t*0.28)*0.04)+pull*0.4;
  col=mix(col,vec3(0.99,0.72,0.64),exp(-dot(q-b2,q-b2)*6.8));
  vec2 b3=vec2(0.55,1.08+sin(t*0.22)*0.03);
  col=mix(col,vec3(0.66,0.90,0.76),exp(-dot(q-b3,q-b3)*5.2));
  vec2 b4=vec2(0.42+sin(t*0.4)*0.06,0.58);
  col=mix(col,vec3(1.0),exp(-dot(q-b4,q-b4)*11.0)*0.42);
  float grain=fract(sin(dot(px,vec2(12.9898,78.233)))*43758.5453);
  col+= (grain-0.5)*0.015;
  return col;
}

float sdBox(vec2 p,vec2 b,float r){
  vec2 q=abs(p)-b+vec2(r);
  return length(max(q,0.0))+min(max(q.x,q.y),0.0)-r;
}

void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
  vec3 base=scene(px);
  vec4 col=vec4(base,1.0);
  for(int i=0;i<12;i++){
    if(i>=uCount) break;
    vec4 r=uRect[i];
    vec2 center=r.xy+r.zw*0.5;
    vec2 halfv=max(r.zw*0.5,vec2(1.0));
    float rad=min(uRad[i],min(halfv.x,halfv.y));
    vec2 p=px-center;
    float sd=sdBox(p,halfv,rad);
    if(sd>1.6) continue;
    float e=1.6;
    vec2 g=vec2(sd-sdBox(p+vec2(e,0.0),halfv,rad), sd-sdBox(p+vec2(0.0,e),halfv,rad));
    vec2 refr=g*16.0+uSlide;
    vec2 bent=px+refr;
    vec3 red=scene(bent+vec2(2.2,0.4));
    vec3 mid=scene(bent);
    vec3 blu=scene(bent-vec2(2.2,-0.3));
    vec3 glass=vec3(red.r,mid.g,blu.b);
    vec3 frost=(scene(bent+vec2(7.0,3.0))+scene(bent+vec2(-6.0,5.0))+scene(bent+vec2(3.0,-7.0))+mid)*0.25;
    glass=mix(glass,frost,0.62);
    glass=mix(glass,vec3(1.0),0.16);
    float rim=smoothstep(1.4,-0.4,sd)*smoothstep(-14.0,-1.0,sd);
    glass+=rim*0.62;
    vec2 light=uPointer-center;
    float spec=pow(clamp(1.0-length((p-light*0.12)/halfv),0.0,1.0),7.0);
    glass+=spec*0.28;
    float inside=smoothstep(1.4,-0.8,sd);
    col=mix(col,vec4(glass,1.0),inside);
  }
  o=col;
}`;

type Lens = { x: number; y: number; w: number; h: number; r: number };

function readLenses(dpr: number): Lens[] {
  const nodes = document.querySelectorAll<HTMLElement>("[data-lens]");
  const list: Lens[] = [];
  nodes.forEach((node) => {
    const box = node.getBoundingClientRect();
    if (box.width < 8 || box.height < 8) return;
    const radius = Number.parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0;
    list.push({
      x: box.x * dpr,
      y: box.y * dpr,
      w: box.width * dpr,
      h: box.height * dpr,
      r: radius * dpr,
    });
  });
  list.sort((a, b) => b.w * b.h - a.w * a.h);
  return list.slice(0, 12);
}

export function LiquidField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const gl = canvas?.getContext("webgl2", { alpha: false, antialias: false, premultipliedAlpha: false });
    const root = document.documentElement;
    if (!canvas || !gl) {
      root.classList.add("no-lens");
      return;
    }
    root.classList.add("lens");
    const program = gl.createProgram();
    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    if (!program || !vs || !fs) {
      root.classList.replace("lens", "no-lens");
      return;
    }
    gl.shaderSource(vs, VERT);
    gl.shaderSource(fs, FRAG);
    gl.compileShader(vs);
    gl.compileShader(fs);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      root.classList.replace("lens", "no-lens");
      return;
    }
    gl.useProgram(program);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const loc = {
      res: gl.getUniformLocation(program, "uRes"),
      time: gl.getUniformLocation(program, "uTime"),
      pointer: gl.getUniformLocation(program, "uPointer"),
      slide: gl.getUniformLocation(program, "uSlide"),
      count: gl.getUniformLocation(program, "uCount"),
      rect: gl.getUniformLocation(program, "uRect"),
      rad: gl.getUniformLocation(program, "uRad"),
    };
    const rects = new Float32Array(12 * 4);
    const radii = new Float32Array(12);
    const pointer = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.35 };
    const slide = { x: 0, y: 0 };
    let lastX = pointer.x;
    let lastY = pointer.y;
    let frame = 0;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const onPointer = (event: PointerEvent) => {
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      if (!reduce) {
        slide.x += dx * 0.85;
        slide.y += dy * 0.85;
      }
    };
    const onScroll = () => {
      if (reduce) return;
      slide.y += 6;
    };
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });

    const draw = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.floor(window.innerWidth * dpr));
      const h = Math.max(1, Math.floor(window.innerHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const lenses = readLenses(dpr);
      rects.fill(0);
      radii.fill(0);
      lenses.forEach((lens, index) => {
        rects[index * 4] = lens.x;
        rects[index * 4 + 1] = lens.y;
        rects[index * 4 + 2] = lens.w;
        rects[index * 4 + 3] = lens.h;
        radii[index] = lens.r;
      });
      slide.x *= 0.9;
      slide.y *= 0.9;
      if (!reduce) {
        slide.x += Math.sin(now * 0.0006) * 0.35;
        slide.y += Math.cos(now * 0.00045) * 0.28;
      }
      gl.viewport(0, 0, w, h);
      gl.uniform2f(loc.res, w, h);
      gl.uniform1f(loc.time, reduce ? 0 : now * 0.001);
      gl.uniform2f(loc.pointer, pointer.x * dpr, pointer.y * dpr);
      gl.uniform2f(loc.slide, slide.x * dpr, slide.y * dpr);
      gl.uniform1i(loc.count, lenses.length);
      gl.uniform4fv(loc.rect, rects);
      gl.uniform1fv(loc.rad, radii);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("scroll", onScroll);
      root.classList.remove("lens");
      gl.deleteProgram(program);
    };
  }, []);

  return <canvas ref={ref} className="liquid-field" aria-hidden="true" />;
}
