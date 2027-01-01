"""
Trains the small network that names a printed piece. See README.md beside this file.

    python train.py --sets SETS/train --unseen SETS/test --out net.pkl
"""
import argparse
import multiprocessing as mp
import pickle
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np

import boards

WIDTHS = (16, 32, 64, 96)


def make(folder, seed, count, workers):
    """Draws, scans and cuts up many boards, on all cores."""
    parts = 24
    jobs = [(folder, seed * 1000 + i, max(1, count // parts)) for i in range(parts)]
    with ProcessPoolExecutor(workers, mp_context=mp.get_context('spawn')) as pool:
        return tuple(np.concatenate(part) for part in zip(*pool.map(boards.batch, jobs)))


def main():
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument('--sets', required=True, help='a folder of piece sets to learn from')
    args.add_argument('--unseen', required=True, help='a folder of other sets, which only test')
    args.add_argument('--out', required=True)
    args.add_argument('--start', help='a network to go on from')
    args.add_argument('--boards', type=int, default=9600)
    args.add_argument('--steps', type=int, default=14000)
    args.add_argument('--seed', type=int, default=1)
    args.add_argument('--workers', type=int, default=4)
    args = args.parse_args()

    began = time.time()
    x, y, _ = make(args.sets, args.seed, args.boards, args.workers)
    test_x, test_y, test_set = make(args.unseen, args.seed + 1, max(24, args.boards // 10), args.workers)
    print('squares', len(x), 'to learn from and', len(test_x), 'to test on', f'{time.time() - began:.0f}s', flush=True)

    import jax
    import jax.numpy as jnp
    import optax

    keys = jax.random.split(jax.random.PRNGKey(args.seed), 6)

    def fresh(key, shape, inputs, scale=1.0):
        return jax.random.normal(key, shape) * (2 / inputs) ** 0.5 * scale

    a, b, c, d = WIDTHS
    params = dict(
        c1=fresh(keys[0], (3, 3, 1, a), 9), b1=jnp.zeros(a),
        c2=fresh(keys[1], (3, 3, a, b), 9 * a), b2=jnp.zeros(b),
        c3=fresh(keys[2], (3, 3, b, c), 9 * b), b3=jnp.zeros(c),
        d1=fresh(keys[3], (9 * c, d), 9 * c), e1=jnp.zeros(d),
        d2=fresh(keys[4], (d, 13), d, 0.3), e2=jnp.zeros(13),
    )
    if args.start:
        with open(args.start, 'rb') as file:
            params = {name: jnp.asarray(value) for name, value in pickle.load(file).items()}

    def conv(x, kernel):
        return jax.lax.conv_general_dilated(x, kernel, (1, 1), 'SAME', dimension_numbers=('NHWC', 'HWIO', 'NHWC'))

    def pool(x):
        return jax.lax.reduce_window(x, -jnp.inf, jax.lax.max, (1, 2, 2, 1), (1, 2, 2, 1), 'VALID')

    def net(params, x, key=None):
        x = (1 - x)[..., None]  # ink is 1
        for i in '123':
            x = pool(jax.nn.relu(conv(x, params['c' + i]) + params['b' + i]))
        x = x.reshape(x.shape[0], -1)
        if key is not None:
            x = x * jax.random.bernoulli(key, 0.8, x.shape) / 0.8
        return jax.nn.relu(x @ params['d1'] + params['e1']) @ params['d2'] + params['e2']

    def loss(params, x, y, key):
        wanted = jax.nn.one_hot(y, 13) * 0.97 + 0.03 / 13
        return -(wanted * jax.nn.log_softmax(net(params, x, key))).sum(-1).mean()

    schedule = optax.warmup_cosine_decay_schedule(1e-4, 1.6e-3 if args.start else 3e-3, min(300, args.steps // 4), args.steps, 1e-5)
    optimizer = optax.adamw(schedule, weight_decay=1e-3)
    state = optimizer.init(params)

    @jax.jit
    def step(params, state, x, y, key):
        value, slope = jax.value_and_grad(loss)(params, x, y, key)
        updates, state = optimizer.update(slope, state, params)
        return optax.apply_updates(params, updates), state, value

    predict = jax.jit(lambda params, x: net(params, x))

    def right():
        size = 1000
        found = [np.asarray(predict(params, test_x[i:i + size].astype(np.float32) / 255)) for i in range(0, len(test_x), size)]
        return np.concatenate(found).argmax(1) == test_y

    rng = np.random.default_rng(args.seed + 2)
    key = keys[5]
    size = 256
    for number in range(1, args.steps + 1):
        chosen = rng.integers(0, len(x), size)
        tiles = x[chosen].astype(np.float32) / 255
        tiles = np.clip(tiles * rng.uniform(0.8, 1.1, (size, 1, 1)).astype(np.float32) + rng.uniform(-0.08, 0.08, (size, 1, 1)).astype(np.float32), 0, 1)
        key, own = jax.random.split(key)
        params, state, value = step(params, state, tiles, y[chosen], own)
        if number % 2000 == 0 or number == args.steps:
            print(number, f'loss {float(value):.3f}, right on unseen sets {right().mean():.4f}', f'{time.time() - began:.0f}s', flush=True)
            with open(args.out, 'wb') as file:
                pickle.dump({name: np.asarray(value) for name, value in params.items()}, file)

    names = [name for name, _ in boards.load(args.unseen)]
    good = right()
    print(' '.join(f'{name}:{good[test_set == i].mean():.2f}' for i, name in enumerate(names) if (test_set == i).any()))


if __name__ == '__main__':
    main()
