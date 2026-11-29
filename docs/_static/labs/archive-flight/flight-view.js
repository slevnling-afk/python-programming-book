import { DroneScene } from '../parameter-flight/drone.js';

const TAU = Math.PI * 2;

export class FlightView extends DroneScene {
  fitCamera() {
    super.fitCamera();
    this.scale *= .88;
    const diameter = Math.max(112, Math.min(184, this.width * .33));
    this.modelScale = diameter / 330 / this.scale;
    this.height = this.state.z + 51 * this.modelScale;
  }

  topView() {
    this.cameraAzimuth = 0;
    this.cameraElevation = Math.PI / 2;
    this.zoom = 1;
  }

  overlay() {
    const { ctx, width, heightPx, state } = this;
    const center = this.project(this.world(state));
    const home = this.project(this.world({ x: 0, y: 0, z: 0 }));
    ctx.save();
    ctx.font = '11px Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#a1bfc8';
    if (width >= 300) ctx.fillText('拖动旋转 · 滚轮缩放', width - 13, heightPx - 17);
    if (home.x > 24 && home.x < width - 24 && home.y < heightPx - 55 && home.y > 54) {
      ctx.textAlign = 'center';
      ctx.fillText('起点', home.x, home.y + 17);
    }
    const active = state.playing;
    const command = state.command;
    if (active && state.action === 'altitude' && this.cameraElevation < 1.48) {
      const foot = this.project(this.world({ ...state, z: 0 }));
      ctx.strokeStyle = '#ffbb79';
      ctx.globalAlpha = .74;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.moveTo(foot.x, foot.y);
      ctx.lineTo(center.x, center.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    if (active && state.action === 'spin') {
      const radius = Math.min(102, Math.max(55, this.width * .17));
      const direction = command.direction === 'left' ? -1 : 1;
      const angle = -Math.PI / 2 + direction * TAU * command.turns * state.progress;
      ctx.strokeStyle = '#ffbb79';
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = .55;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.arc(center.x, center.y - 10, radius, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffbb79';
      ctx.beginPath();
      ctx.arc(center.x + radius * Math.cos(angle), center.y - 10 + radius * Math.sin(angle), 4, 0, TAU);
      ctx.fill();
    }
    this.drawNoseMarker();
    ctx.restore();
  }

  drawNoseMarker() {
    const { ctx, width, heightPx } = this;
    const nose = this.project(this.local({ x: 0, y: 23, z: 65 }));
    const tip = this.project(this.local({ x: 0, y: 23, z: 134 }));
    const dx = tip.x - nose.x;
    const dy = tip.y - nose.y;
    const length = Math.hypot(dx, dy);
    if (tip.x < 18 || tip.x > width - 18 || tip.y < 16 || tip.y > heightPx - 28 || length < 7) return;
    const ux = dx / length;
    const uy = dy / length;
    ctx.strokeStyle = '#ffd497';
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    ctx.moveTo(nose.x, nose.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.lineTo(tip.x - 8 * ux - 5 * uy, tip.y - 8 * uy + 5 * ux);
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(tip.x - 8 * ux + 5 * uy, tip.y - 8 * uy - 5 * ux);
    ctx.stroke();
  }
}
