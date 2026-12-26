// 固定步长游戏循环：逻辑按固定 dt 推进，渲染跟随刷新率
// 之后接入局域网联机时，update 里会换成"消费服务端快照 + 客户端预测"的版本
export function startLoop({ update, render, fixedStep = 1 / 60, maxSubSteps = 5 }) {
  let last = performance.now();
  let acc = 0;
  let raf = 0;

  function frame(now) {
    raf = requestAnimationFrame(frame);

    let dt = (now - last) / 1000;
    last = now;
    // 切后台或卡顿时不要一次性补太多物理步
    if (dt > 0.1) dt = 0.1;
    acc += dt;

    let steps = 0;
    while (acc >= fixedStep && steps < maxSubSteps) {
      update(fixedStep);
      acc -= fixedStep;
      steps++;
    }
    if (acc > fixedStep) acc = fixedStep;

    render(now / 1000);
  }

  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}
