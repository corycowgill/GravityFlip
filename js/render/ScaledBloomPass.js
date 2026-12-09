import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
// Blur the glow at reduced resolution; scene, HUD and final output stay sharp.
export class ScaledBloomPass extends UnrealBloomPass {
  setSize(width,height){super.setSize(Math.max(1,Math.round(width*.75)),Math.max(1,Math.round(height*.75)));}
}
