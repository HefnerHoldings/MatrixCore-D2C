import { useEffect, useRef } from "react";
import "./_group.css";

const VERT = `attribute vec2 a_pos;
void main(){gl_Position=vec4(a_pos,0.0,1.0);}`;

const FRAG = `precision highp float;
uniform float u_time;
uniform vec2 u_res;

// Hash + value noise (cheap, robust)
float hash(vec3 p){p=fract(p*0.3183099+vec3(0.1,0.2,0.3));p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float vnoise(vec3 x){
  vec3 p=floor(x);vec3 f=fract(x);f=f*f*(3.0-2.0*f);
  return mix(mix(mix(hash(p+vec3(0,0,0)),hash(p+vec3(1,0,0)),f.x),
                 mix(hash(p+vec3(0,1,0)),hash(p+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(p+vec3(0,0,1)),hash(p+vec3(1,0,1)),f.x),
                 mix(hash(p+vec3(0,1,1)),hash(p+vec3(1,1,1)),f.x),f.y),f.z);
}
float fbm(vec3 p){
  float v=0.0,a=0.5;
  for(int i=0;i<5;i++){v+=a*vnoise(p);p*=2.02;a*=0.5;}
  return v;
}

void main(){
  vec2 uv=(gl_FragCoord.xy-0.5*u_res)/min(u_res.x,u_res.y);
  float d=length(uv);
  float t=u_time*0.35;

  // sphere edge
  float sphere=smoothstep(0.45,0.41,d);
  float rim=smoothstep(0.39,0.45,d)*smoothstep(0.50,0.45,d);

  // project onto hemisphere (z) for noise sampling
  float z=sqrt(max(0.0,0.45*0.45-d*d));
  vec3 p=vec3(uv*4.0,z*4.0);

  // swirl
  float ang=t*0.6;
  mat2 R=mat2(cos(ang),-sin(ang),sin(ang),cos(ang));
  p.xy=R*p.xy;

  float n=fbm(p+vec3(0.0,0.0,t));
  float n2=fbm(p*1.6-vec3(t*0.7,0.0,0.0));
  float fluid=mix(n,n2,0.5);
  fluid=pow(fluid,1.2);

  // petrol palette (lysere for synlighet)
  vec3 deep   = vec3(0.040,0.220,0.310);
  vec3 anchor = vec3(0.063,0.416,0.522);
  vec3 mid    = vec3(0.180,0.620,0.790);
  vec3 high   = vec3(0.420,0.820,0.940);
  vec3 spec   = vec3(0.85,0.96,1.00);

  vec3 col=mix(deep,anchor,fluid);
  col=mix(col,mid,smoothstep(0.45,0.80,fluid));
  col=mix(col,high,smoothstep(0.70,0.95,fluid)*0.85);
  col+=spec*pow(fluid,8.0)*0.9;

  // fake lighting: bright top-left
  float light=clamp(dot(normalize(vec3(uv,z+0.001)),normalize(vec3(-0.4,0.5,0.8))),0.0,1.0);
  col*=0.55+0.85*light;

  // dark core punch
  float core=smoothstep(0.18,0.0,d);
  col=mix(col,vec3(0.0,0.02,0.05),core*0.65);

  // bright fresnel rim
  col+=vec3(0.45,0.85,1.0)*rim*1.3;

  // outer halo
  float halo=smoothstep(0.62,0.45,d)*(1.0-sphere);
  vec3 outCol=col*sphere+vec3(0.08,0.42,0.58)*halo*0.7+vec3(0.45,0.85,1.0)*rim;
  float a=clamp(sphere+halo*0.35+rim*0.6,0.0,1.0);

  gl_FragColor=vec4(outCol,a);
}`;

export function Fluid() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const SIZE = 240;
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    canvas.style.width = SIZE + "px";
    canvas.style.height = SIZE + "px";

    const gl = canvas.getContext("webgl", { premultipliedAlpha: false, alpha: true, antialias: true });
    if (!gl) {
      console.error("[Fluid] WebGL not supported");
      return;
    }

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.error("[Fluid] shader err:", gl.getShaderInfoLog(s));
      }
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error("[Fluid] link err:", gl.getProgramInfoLog(prog));
      return;
    }
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const uTime = gl.getUniformLocation(prog, "u_time");
    const uRes = gl.getUniformLocation(prog, "u_res");
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    let raf = 0;
    const start = performance.now();
    const loop = () => {
      gl.uniform1f(uTime, (performance.now() - start) / 1000);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="orb-stage">
      <div className="label">Variant B</div>
      <h2>Fluid Shader — ChatGPT-stil</h2>
      <div className="frame"><canvas ref={ref} /></div>
      <p className="desc">WebGL fragment-shader med roterende fbm-noise på sfære, fake-lys og bright fresnel-rim. Organisk, levende — samme estetikk som ChatGPT Voice + ElevenLabs Orb.</p>
    </div>
  );
}
