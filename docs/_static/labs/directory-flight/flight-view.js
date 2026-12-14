import { FlightView as ArchiveFlightView } from '../archive-flight/flight-view.js';

export class FlightView extends ArchiveFlightView {
  play(commands, startAt = 0) {
    const plan = super.play(commands);
    if (startAt > 0 && plan.segments[startAt]) {
      this.elapsed = plan.segments[startAt].startTime;
      this.advance(0);
      this.notify();
    }
    return plan;
  }

  ground() {
    super.ground();
    const segment = this.plan.segments[this.state.index];
    if (!this.state.playing || !segment || !['move', 'route'].includes(segment.action)) return;

    const targets = segment.action === 'route'
      ? segment.command.points : [[segment.end.x, segment.end.y]];
    targets.forEach(([x, y]) => {
      this.ring(x, .12, -y, 2.1, '#e4cbff', 1.4, { world: true, alpha: .9 });
    });
  }

  overlay() {
    super.overlay();
    const segment = this.plan.segments[this.state.index];
    if (!this.state.playing || !segment || !['move', 'route'].includes(segment.action)) return;
    const label = segment.action === 'route' ? '终点' : '目标点';
    const point = this.project(this.world({ ...segment.end, z: 0 }));
    if (point.x < 42 || point.x > this.width - 48 || point.y < 63 || point.y > this.heightPx - 48) return;
    const { ctx } = this;
    ctx.save();
    ctx.font = '11px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e5ceff';
    ctx.fillText(label, point.x, point.y - 11);
    ctx.restore();
  }
}
