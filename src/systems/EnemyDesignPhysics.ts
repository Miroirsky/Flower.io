import {
  getDesignBalls,
  resolveElementAttachBallId,
  resolveHeadBall,
  type BallDesignElement,
  type EditableEnemyDesign,
} from '../data/enemyDesign';

export interface LiveBallPose {
  readonly ballId: string;
  /** World X position of this ball center (world units). */
  x: number;
  /** World Y position of this ball center (world units). */
  y: number;
  /** World rotation angle of this ball (radians). */
  angle: number;
  /** Scaled collision & visual radius of this ball (world units). */
  radius: number;
  /** Design-space rest center X. */
  readonly restX: number;
  /** Design-space rest center Y. */
  readonly restY: number;
}

interface RigidCluster {
  readonly ballIds: string[];
}

interface FlexibleFollowStep {
  readonly childClusterIdx: number;
  readonly parentBallId: string;
  readonly childBallId: string;
  /** Rest center-to-center distance in design units. */
  readonly restDist: number;
  /** Angle (radians) from childBall toward parentBall in rest pose (heading = 0). */
  readonly restTowardParentAngle: number;
}

interface CompiledDesignRig {
  readonly headBallId: string | null;
  readonly headRestX: number;
  readonly headRestY: number;
  readonly ballsById: Map<string, BallDesignElement>;
  readonly clusters: RigidCluster[];
  readonly headClusterIdx: number;
  readonly followSteps: FlexibleFollowStep[];
  readonly extraFlexLinks: readonly {
    readonly aBallId: string;
    readonly bBallId: string;
    readonly restDist: number;
  }[];
  /** Pre-resolved attachment ball ID for every element index in `design.elements`. */
  readonly elementAttachBallIds: (string | null)[];
  readonly hasFlexibleLinks: boolean;
}

function compileDesignRig(design: EditableEnemyDesign): CompiledDesignRig {
  const balls = getDesignBalls(design);
  const ballsById = new Map<string, BallDesignElement>();
  for (let i = 0; i < balls.length; i++) {
    ballsById.set(balls[i].id, balls[i]);
  }

  const head = resolveHeadBall(design);
  const headBallId = head ? head.id : null;
  const headRestX = head ? head.x : 0;
  const headRestY = head ? head.y : 0;

  // Union-Find to group balls connected by 'rigid' links into rigid-body clusters
  const parent = new Map<string, string>();
  for (const b of balls) {
    parent.set(b.id, b.id);
  }
  const find = (id: string): string => {
    let curr = id;
    while (parent.get(curr) !== curr) {
      curr = parent.get(curr)!;
    }
    let walk = id;
    while (parent.get(walk) !== curr) {
      const next = parent.get(walk)!;
      parent.set(walk, curr);
      walk = next;
    }
    return curr;
  };
  const union = (a: string, b: string): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      parent.set(rb, ra);
    }
  };

  for (const link of design.links) {
    if (
      link.type === 'rigid' &&
      ballsById.has(link.fromBallId) &&
      ballsById.has(link.toBallId)
    ) {
      union(link.fromBallId, link.toBallId);
    }
  }

  // Group into cluster lists
  const rootToClusterIdx = new Map<string, number>();
  const clusters: RigidCluster[] = [];
  for (const b of balls) {
    const r = find(b.id);
    let idx = rootToClusterIdx.get(r);
    if (idx === undefined) {
      idx = clusters.length;
      rootToClusterIdx.set(r, idx);
      clusters.push({ ballIds: [] });
    }
    clusters[idx].ballIds.push(b.id);
  }

  const headClusterIdx = headBallId ? (rootToClusterIdx.get(find(headBallId)) ?? 0) : 0;

  // Build adjacency list over 'flexible' links between distinct rigid clusters
  interface FlexEdge {
    readonly fromBallId: string;
    readonly toBallId: string;
    readonly toClusterIdx: number;
  }
  const adj: FlexEdge[][] = clusters.map(() => []);
  for (const link of design.links) {
    if (link.type !== 'flexible') continue;
    if (!ballsById.has(link.fromBallId) || !ballsById.has(link.toBallId)) continue;
    const cA = rootToClusterIdx.get(find(link.fromBallId));
    const cB = rootToClusterIdx.get(find(link.toBallId));
    if (cA === undefined || cB === undefined || cA === cB) continue;
    adj[cA].push({ fromBallId: link.fromBallId, toBallId: link.toBallId, toClusterIdx: cB });
    adj[cB].push({ fromBallId: link.toBallId, toBallId: link.fromBallId, toClusterIdx: cA });
  }

  // BFS from headClusterIdx so the head pulls all flexibly-linked clusters in topological order
  const visited = new Set<number>();
  const followSteps: FlexibleFollowStep[] = [];
  const extraFlexLinks: { aBallId: string; bBallId: string; restDist: number }[] = [];
  const usedEdgePairs = new Set<string>();

  if (clusters.length > 0) {
    const queue: number[] = [headClusterIdx];
    visited.add(headClusterIdx);

    while (queue.length > 0) {
      const currIdx = queue.shift()!;
      const edges = adj[currIdx];
      for (let i = 0; i < edges.length; i++) {
        const edge = edges[i];
        const pairKey =
          edge.fromBallId < edge.toBallId
            ? `${edge.fromBallId}|${edge.toBallId}`
            : `${edge.toBallId}|${edge.fromBallId}`;

        if (!visited.has(edge.toClusterIdx)) {
          visited.add(edge.toClusterIdx);
          usedEdgePairs.add(pairKey);
          const pBall = ballsById.get(edge.fromBallId)!;
          const cBall = ballsById.get(edge.toBallId)!;
          const dx = pBall.x - cBall.x;
          const dy = pBall.y - cBall.y;
          const restDist = Math.max(0.05, Math.hypot(dx, dy));
          const restTowardParentAngle = Math.atan2(dy, dx);
          followSteps.push({
            childClusterIdx: edge.toClusterIdx,
            parentBallId: edge.fromBallId,
            childBallId: edge.toBallId,
            restDist,
            restTowardParentAngle,
          });
          queue.push(edge.toClusterIdx);
        } else if (!usedEdgePairs.has(pairKey)) {
          usedEdgePairs.add(pairKey);
          const aBall = ballsById.get(edge.fromBallId)!;
          const bBall = ballsById.get(edge.toBallId)!;
          extraFlexLinks.push({
            aBallId: edge.fromBallId,
            bBallId: edge.toBallId,
            restDist: Math.max(0.05, Math.hypot(aBall.x - bBall.x, aBall.y - bBall.y)),
          });
        }
      }
    }

    // Any cluster unreachable from the head (unlinked floating balls) moves rigidly with the head
    for (let c = 0; c < clusters.length; c++) {
      if (!visited.has(c)) {
        clusters[headClusterIdx].ballIds.push(...clusters[c].ballIds);
        clusters[c].ballIds.length = 0;
      }
    }
  }

  const elementAttachBallIds = design.elements.map((el) =>
    resolveElementAttachBallId(design, el),
  );

  return {
    headBallId,
    headRestX,
    headRestY,
    ballsById,
    clusters,
    headClusterIdx,
    followSteps,
    extraFlexLinks,
    elementAttachBallIds,
    hasFlexibleLinks: followSteps.length > 0,
  };
}

/**
 * Runtime kinematic pose state for one spawned mob instance (used identically by
 * in-game `Enemy` and the Design Editor's live movement preview!).
 */
export class EnemyDesignInstanceState {
  public design: EditableEnemyDesign;
  public sizeScale: number;
  public readonly ballPoses: LiveBallPose[] = [];
  public readonly ballPoseMap = new Map<string, LiveBallPose>();
  public walkPhase = 0;
  public moveIntensity = 0;

  private rig: CompiledDesignRig;
  private lastHeadX = 0;
  private lastHeadY = 0;
  private lastHeadAngle = 0;

  constructor(design: EditableEnemyDesign, sizeScale = 1) {
    this.design = design;
    this.sizeScale = Math.max(0.05, sizeScale);
    this.rig = compileDesignRig(design);
    this.rebuildPoseBuffers();
    this.resetAt(0, 0, 0);
  }

  public get hasFlexibleLinks(): boolean {
    return this.rig.hasFlexibleLinks;
  }

  public get headRestX(): number {
    return this.rig.headRestX;
  }

  public get headRestY(): number {
    return this.rig.headRestY;
  }

  public get headBallId(): string | null {
    return this.rig.headBallId;
  }

  public getAttachBallIdForElement(elementIndex: number): string | null {
    return this.rig.elementAttachBallIds[elementIndex] ?? this.rig.headBallId;
  }

  /** Recompiles the rig after live edits in the editor while keeping current head pose. */
  public setDesign(design: EditableEnemyDesign, sizeScale = this.sizeScale): void {
    this.design = design;
    this.sizeScale = Math.max(0.05, sizeScale);
    this.rig = compileDesignRig(design);
    this.rebuildPoseBuffers();
    this.resetAt(this.lastHeadX, this.lastHeadY, this.lastHeadAngle);
  }

  public setSizeScale(sizeScale: number): void {
    this.sizeScale = Math.max(0.05, sizeScale);
    for (const pose of this.ballPoses) {
      const ball = this.rig.ballsById.get(pose.ballId);
      if (ball) {
        pose.radius = Math.max(0.04, ball.diameter * 0.5 * this.sizeScale);
      }
    }
  }

  /** Places all balls in their exact rest pose transformed to (headX, headY, headAngle). */
  public resetAt(headX: number, headY: number, headAngle: number): void {
    this.lastHeadX = headX;
    this.lastHeadY = headY;
    this.lastHeadAngle = headAngle;
    const c = Math.cos(headAngle);
    const s = Math.sin(headAngle);
    const scale = this.sizeScale;
    const rx0 = this.rig.headRestX;
    const ry0 = this.rig.headRestY;

    for (let i = 0; i < this.ballPoses.length; i++) {
      const pose = this.ballPoses[i];
      const dx = (pose.restX - rx0) * scale;
      const dy = (pose.restY - ry0) * scale;
      pose.x = headX + dx * c - dy * s;
      pose.y = headY + dx * s + dy * c;
      pose.angle = headAngle;
    }
  }

  /**
   * Advances the mob's rigid & flexible ball kinematics given the new head position and heading.
   * Also updates walking animation phase from actual head displacement.
   */
  public step(
    headX: number,
    headY: number,
    headAngle: number,
    deltaTime: number,
    explicitSpeed?: number,
  ): void {
    const dt = Math.max(0, deltaTime);
    const movedDist = Math.hypot(headX - this.lastHeadX, headY - this.lastHeadY);
    const instSpeed = explicitSpeed ?? (dt > 1e-4 ? movedDist / dt : 0);
    const targetIntensity = Math.min(1, instSpeed / 0.45);
    const smooth = 1 - Math.exp(-10 * dt);
    this.moveIntensity += (targetIntensity - this.moveIntensity) * smooth;
    this.walkPhase += dt * (3.2 + Math.min(10, instSpeed * 4.5));

    this.lastHeadX = headX;
    this.lastHeadY = headY;
    this.lastHeadAngle = headAngle;

    if (this.ballPoses.length === 0) {
      return;
    }

    const scale = this.sizeScale;
    const rig = this.rig;

    // 1. Place the head rigid cluster rigidly at (headX, headY, headAngle)
    const headCluster = rig.clusters[rig.headClusterIdx];
    if (headCluster) {
      const c = Math.cos(headAngle);
      const s = Math.sin(headAngle);
      for (let i = 0; i < headCluster.ballIds.length; i++) {
        const pose = this.ballPoseMap.get(headCluster.ballIds[i]);
        if (!pose) continue;
        const dx = (pose.restX - rig.headRestX) * scale;
        const dy = (pose.restY - rig.headRestY) * scale;
        pose.x = headX + dx * c - dy * s;
        pose.y = headY + dx * s + dy * c;
        pose.angle = headAngle;
      }
    }

    // 2. Solve flexible-follow hierarchy in BFS order from the head outward
    for (let i = 0; i < rig.followSteps.length; i++) {
      const step = rig.followSteps[i];
      const parentPose = this.ballPoseMap.get(step.parentBallId);
      const childPose = this.ballPoseMap.get(step.childBallId);
      if (!parentPose || !childPose) continue;

      const targetDist = step.restDist * scale;
      const vx = childPose.x - parentPose.x;
      const vy = childPose.y - parentPose.y;
      const dist = Math.hypot(vx, vy);

      if (dist > 1e-5) {
        childPose.x = parentPose.x + (vx / dist) * targetDist;
        childPose.y = parentPose.y + (vy / dist) * targetDist;
      } else {
        const backAngle = parentPose.angle + step.restTowardParentAngle + Math.PI;
        childPose.x = parentPose.x + Math.cos(backAngle) * targetDist;
        childPose.y = parentPose.y + Math.sin(backAngle) * targetDist;
      }

      const towardParentAngle = Math.atan2(
        parentPose.y - childPose.y,
        parentPose.x - childPose.x,
      );
      const clusterAngle = towardParentAngle - step.restTowardParentAngle;
      childPose.angle = clusterAngle;

      // Rigidly position all other balls inside this child rigid cluster
      const childCluster = rig.clusters[step.childClusterIdx];
      if (childCluster && childCluster.ballIds.length > 1) {
        const c = Math.cos(clusterAngle);
        const s = Math.sin(clusterAngle);
        for (let j = 0; j < childCluster.ballIds.length; j++) {
          const otherId = childCluster.ballIds[j];
          if (otherId === step.childBallId) continue;
          const otherPose = this.ballPoseMap.get(otherId);
          if (!otherPose) continue;
          const dx = (otherPose.restX - childPose.restX) * scale;
          const dy = (otherPose.restY - childPose.restY) * scale;
          otherPose.x = childPose.x + dx * c - dy * s;
          otherPose.y = childPose.y + dx * s + dy * c;
          otherPose.angle = clusterAngle;
        }
      }
    }

    // 3. Relax any extra non-tree flexible loop links softly
    for (let iter = 0; iter < 2 && rig.extraFlexLinks.length > 0; iter++) {
      for (let i = 0; i < rig.extraFlexLinks.length; i++) {
        const extra = rig.extraFlexLinks[i];
        const a = this.ballPoseMap.get(extra.aBallId);
        const b = this.ballPoseMap.get(extra.bBallId);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 1e-5) continue;
        const target = extra.restDist * scale;
        const diff = (dist - target) * 0.25;
        const nx = dx / dist;
        const ny = dy / dist;
        if (extra.bBallId !== rig.headBallId) {
          b.x -= nx * diff;
          b.y -= ny * diff;
        }
        if (extra.aBallId !== rig.headBallId) {
          a.x += nx * diff;
          a.y += ny * diff;
        }
      }
    }
  }

  /** Shifts every ball by (dx, dy) (e.g. after knockback or wall push on the head). */
  public translateAll(dx: number, dy: number): void {
    this.lastHeadX += dx;
    this.lastHeadY += dy;
    for (let i = 0; i < this.ballPoses.length; i++) {
      this.ballPoses[i].x += dx;
      this.ballPoses[i].y += dy;
    }
  }

  /** Computes the maximum distance from (headX, headY) to the outer edge of any ball. */
  public computeLiveBoundingRadius(headX: number, headY: number): number {
    let maxR = 0.45 * this.sizeScale;
    for (let i = 0; i < this.ballPoses.length; i++) {
      const p = this.ballPoses[i];
      const reach = Math.hypot(p.x - headX, p.y - headY) + p.radius;
      if (reach > maxR) {
        maxR = reach;
      }
    }
    return maxR;
  }

  private rebuildPoseBuffers(): void {
    this.ballPoses.length = 0;
    this.ballPoseMap.clear();
    const balls = getDesignBalls(this.design);
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      const pose: LiveBallPose = {
        ballId: b.id,
        x: b.x * this.sizeScale,
        y: b.y * this.sizeScale,
        angle: 0,
        radius: Math.max(0.04, b.diameter * 0.5 * this.sizeScale),
        restX: b.x,
        restY: b.y,
      };
      this.ballPoses.push(pose);
      this.ballPoseMap.set(b.id, pose);
    }
  }
}
