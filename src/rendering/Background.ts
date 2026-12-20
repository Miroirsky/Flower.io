import { Mesh, MeshGeometry, Shader } from 'pixi.js';
import { GAME_CONFIG } from '../game/config';
import vertexShader from './shaders/background.vert?raw';
import fragmentShader from './shaders/background.frag?raw';

export class Background {
  public readonly view: Mesh<MeshGeometry, Shader>;
  private readonly shader: Shader;

  constructor(width: number, height: number, worldScale = 1) {
    const geometry = new MeshGeometry({
      positions: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });

    this.shader = Shader.from({
      gl: {
        vertex: vertexShader,
        fragment: fragmentShader,
      },
      resources: {
        backgroundUniforms: {
          uViewportSize: {
            value: new Float32Array([width, height]),
            type: 'vec2<f32>',
          },
          uCameraOffset: {
            value: new Float32Array([0, 0]),
            type: 'vec2<f32>',
          },
          uWorldScale: {
            value: worldScale,
            type: 'f32',
          },
          uBaseColor: {
            value: new Float32Array(GAME_CONFIG.background.baseColor),
            type: 'vec3<f32>',
          },
          uDarkTone: {
            value: new Float32Array(GAME_CONFIG.background.darkTone),
            type: 'vec3<f32>',
          },
          uLightTone: {
            value: new Float32Array(GAME_CONFIG.background.lightTone),
            type: 'vec3<f32>',
          },
        },
      },
    });

    this.view = new Mesh({
      geometry,
      shader: this.shader,
    });

    this.resize(width, height, worldScale);
  }

  public resize(width: number, height: number, worldScale: number): void {
    this.view.scale.set(width, height);

    const uniforms = this.shader.resources.backgroundUniforms.uniforms as {
      uViewportSize: Float32Array;
      uWorldScale: number;
    };
    uniforms.uViewportSize[0] = width;
    uniforms.uViewportSize[1] = height;
    uniforms.uWorldScale = worldScale;
  }

  public setCameraOffset(x: number, y: number): void {
    const uniforms = this.shader.resources.backgroundUniforms.uniforms as {
      uCameraOffset: Float32Array;
    };
    uniforms.uCameraOffset[0] = x;
    uniforms.uCameraOffset[1] = y;
  }

  public destroy(): void {
    this.view.destroy({ children: true, texture: false });
  }
}
