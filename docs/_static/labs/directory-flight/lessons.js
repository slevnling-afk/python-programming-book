// 模块五 · 项目四。各段都以一条完整的飞行指令或分支结束。
const field = (id, answer, hint, accepted = []) => ({ id, answer, hint, accepted });
const quoted = (id, value, hint) => field(id, '"' + value + '"', hint, ["'" + value + "'"]);
const stages = (...labels) => labels.map(label => ({ label }));
const scenario = (label, directories = [], files = {}) => ({ label, directories, files });
const card = (label, task, directories = [], files = {}) =>
  scenario(label, directories, { 'task.json': JSON.stringify(task, null, 2), ...files });

export const lessons = [
  {
    id: 'dispatch-directory',
    title: '建立任务基地，放行第一架无人机',
    shortTitle: '建立任务基地',
    topic: '5.4.1 · 一级目录、多级目录和路径拼接',
    description: '为采集任务创建专用目录。一级目录准备好后调整飞行高度，任务子目录就绪后前往采集点。',
    challenge: '先完成第 1 空，观察目录树新增的一级目录。切换任务卡，预测无人机是上升还是下降。',
    concept: '一级目录的父目录须已存在。创建多级目录可用 exist_ok=True，允许反复确认同一路径。',
    scenarios: [
      card('北塔高空巡检', { id: 'MIS-NORTH', height: 34, target: [25, 15] }),
      card('河滩低空采集', { id: 'MIS-RIVER', height: 6, target: [-22, -15] }),
    ],
    stages: stages('建一级目录，调整高度', '建任务子目录，飞往采集点'),
    code: String.raw`import os
import json

with open("task.json", encoding="utf-8") as f:
    task = json.load(f)
base = "uav_data"
os.{{create_base}}(base)
commands = []
if os.path.isdir(base):
    commands.append({"action": "altitude",
                     "height": task["height"], "speed": 12})
print("一级目录已建立：", base)
# @stage
mission_dir = os.path.{{join_mission}}(base, task["id"])
for name in ("logs", "sensors", "photos"):
    os.{{create_tree}}(os.path.join(mission_dir, name),
                      exist_ok={{allow_existing}})
children = sorted(os.listdir(mission_dir))
if len(children) == 3:
    x, y = task["target"]
    commands.append({"action": "move", "x": x, "y": y, "speed": 12})
print("任务目录：", mission_dir, children)`,
    watch: ['base', 'mission_dir', 'children'],
    blanks: [
      field('create_base', 'mkdir', '在当前目录里创建一层文件夹。填 os 中创建一级目录的函数名。'),
      field('join_mission', 'join', '把两个路径部分组合为系统路径。填 os.path 的函数名。'),
      field('create_tree', 'makedirs', '任务目录的父级还没建，需要一次建立多级目录。'),
      field('allow_existing', 'True', '允许目录已经存在。填写 Python 布尔值。'),
    ],
  },
  {
    id: 'clear-staging',
    title: '清理空机位与装满旧数据的缓存',
    shortTitle: '清理空 / 非空目录',
    topic: '5.4.1 · rmdir / shutil.rmtree',
    description: '先释放空机位，试旋确认机头方向，再清除包含过期记录的整棵缓存目录。观察保留区是否仍在。',
    challenge: '两个目录的删除条件不同。删除前展开文件树，比较空机位和缓存目录；再确认保留区完好。',
    concept: 'rmdir 只适用于空目录。rmtree 会删除整个子树，应核对路径。本关的目标是内置任务的虚拟缓存。',
    scenarios: [
      scenario('东侧缓存 · 一层旧记录', ['scratch/pad_empty'], {
        'scratch/cache/stale.txt': '上一轮航点',
        'retained/latest.txt': '保留：本轮航点',
      }),
      scenario('西侧缓存 · 三份分层记录', ['scratch/pad_empty'], {
        'scratch/cache/stale.txt': '上一轮航点',
        'scratch/cache/backup/stale.txt': '旧副本',
        'scratch/cache/photos/list.txt': '过期图像清单',
        'retained/latest.txt': '保留：本轮航点',
      }),
    ],
    stages: stages('移除空机位，原地检查航向', '核对并清理缓存，返航'),
    code: String.raw`import os
import shutil

pad = "scratch/pad_empty"
cache = "scratch/cache"
os.{{remove_empty}}(pad)
cache_items = len(os.listdir(cache))
commands = []
if not os.path.exists(pad):
    commands.append({"action": "spin", "direction": "right",
                     "turns": min(cache_items * 0.5, 1.5), "speed": 110})
print("空机位已移除：", not os.path.exists(pad))
# @stage
if os.path.isdir(cache):
    shutil.{{remove_tree}}(cache)
retained = os.path.isfile("retained/latest.txt")
clean = not os.path.exists(cache) and retained
if clean:
    commands.append({"action": "return", "height": 12 + 3 * cache_items,
                     "speed": 12})
print("缓存已清除且保留区完好：", clean)`,
    watch: ['pad', 'cache', 'cache_items', 'retained', 'clean'],
    blanks: [
      field('remove_empty', 'rmdir', '删除已经确认为空的目录。填 os 的函数名。'),
      field('remove_tree', 'rmtree', '删除这里指定的缓存目录及其内容。填 shutil 的递归目录删除函数名。'),
    ],
  },
  {
    id: 'map-audit',
    title: '沿目录清单做航点巡检',
    shortTitle: '目录树巡检',
    topic: '5.4.2 · listdir / os.walk',
    description: '先列出采集区的直属子目录，飞往第一站。再逐层查找标记文件，按找到的坐标飞行并复核航线。',
    challenge: '先预测嵌套在子目录中的点能否被单层列表找到。分别运行两张采集卡，比较复核航迹的长短。',
    concept: 'listdir 返回指定目录中的直接条目。os.walk 逐层给出 root、dirs 和 files，可访问更深层的文件。',
    scenarios: [
      scenario('南堤 · 两个标记点', ['survey/A', 'survey/B'], {
        'survey/A/points/point.txt': '8,10',
        'survey/B/points/point.txt': '-12,-8',
      }),
      scenario('峡谷 · 四个标记点', ['survey/B', 'survey/C'], {
        'survey/B/east/point.txt': '15,11',
        'survey/B/west/point.txt': '-16,9',
        'survey/C/high/point.txt': '-15,-9',
        'survey/C/low/point.txt': '16,-11',
      }),
    ],
    stages: stages('查看直接子目录，前往第一站', '逐层读取航点，巡航并复核'),
    code: String.raw`import os

sector_map = {"A": (-9, 8), "B": (11, 9), "C": (4, -10)}
levels = sorted(os.{{one_level}}("survey"))
sectors = [name for name in levels
           if os.path.isdir(os.path.join("survey", name))]
x, y = sector_map[sectors[0]]
commands = [{"action": "move", "x": x, "y": y, "speed": 12}]
print("直接采集区：", sectors)
# @stage
waypoints = []
for root, dirs, files in os.{{walk_tree}}("survey"):
    dirs.sort()
    print("目录树：", root, dirs, files)
    if "point.txt" in files:
        with open(os.path.join(root, "point.txt"), encoding="utf-8") as f:
            x, y = map(int, f.read().split(","))
        waypoints.append([x, y])
if waypoints:
    commands.append({"action": "route", "points": waypoints, "speed": 15})
    loops = 1 if len(waypoints) >= 4 else 0.5
    commands.append({"action": "figure8", "loops": loops,
                     "scale": 10, "speed": 14})`,
    watch: ['levels', 'sectors', 'waypoints', 'loops'],
    blanks: [
      field('one_level', 'listdir', '列出 survey 下直接存放的条目。填 os 的函数名。'),
      field('walk_tree', 'walk', '每次得到当前目录、子目录列表和文件列表。填 os 的函数名。'),
    ],
  },
  {
    id: 'photo-lane',
    title: '为影像目录改名，避开同名冲突',
    shortTitle: '影像目录改名',
    topic: '5.4.2 · exists / rename',
    description: '把采集中的 photos 命名为 images。原目录存在且新名字可用时，批准飞往影像采集区；遇到已有目录时留在原位试旋。',
    challenge: '比较可改名和同名占用情境，确认重命名后原目录是否消失，原来的文件是否还在。',
    concept: 'os.rename 可以改目录名。先判断源路径和目标路径，才能有意识地处理重名。',
    scenarios: [
      card('新任务 · 名称可用', { target: [24, -15] }, [], {
        'survey/photos/capture.txt': '本轮影像清单',
      }),
      card('延续任务 · 已有 images', { target: [-22, 16] }, [], {
        'survey/photos/capture.txt': '本轮影像清单',
        'survey/images/existing.txt': '历史影像清单',
      }),
    ],
    stages: stages('检查目标路径，决定检查高度', '按条件改名或留在原位试旋'),
    code: String.raw`import os
import json

src, dst = "survey/photos", "survey/images"
occupied = os.path.{{check_target}}(dst)
ready = os.path.isdir(src) and not occupied
commands = [{"action": "altitude", "height": 22 if ready else 7,
             "speed": 11}]
print("目标已占用：", occupied)
# @stage
if ready:
    os.{{rename_folder}}(src, dst)
renamed = os.path.isdir(dst) and not os.path.exists(src)
if renamed:
    with open("task.json", encoding="utf-8") as f:
        x, y = json.load(f)["target"]
    commands.append({"action": "move", "x": x, "y": y, "speed": 12})
else:
    commands.append({"action": "spin", "turns": 1,
                     "direction": "left", "speed": 105})
print("重命名成功：", renamed)`,
    watch: ['src', 'dst', 'occupied', 'ready', 'renamed'],
    blanks: [
      field('check_target', 'exists', '判断路径是否已经存在。文件和目录都算占用。'),
      field('rename_folder', 'rename', '以源路径、目标路径为参数，给目录改名。', []),
    ],
  },
  {
    id: 'telemetry-write',
    title: '写入飞行日志，接力追加第二个采样点',
    shortTitle: '写入 / 追加日志',
    topic: '5.4.3 · open 的 w / a 模式',
    description: '用新任务首行建立日志，再把第二次采集的数据加到末尾。无人机读取日志中的坐标依次复测。',
    challenge: '试一遍空白日志和已有旧记录的情境，看看写入和追加分别怎样改变行数与航点。',
    concept: 'w 创建文件或覆盖原内容。a 也能创建文件，对已有文件则在末尾追加。比较运行前后的日志能看见区别。',
    scenarios: [
      card('平原 · 新飞行日志', { first: '18,12', second: '-14,19' }, ['logs']),
      card('河湾 · 覆盖旧任务日志', { first: '-21,-8', second: '10,-20' }, [], {
        'logs/flight.log': '99,99\n88,88\n',
      }),
    ],
    stages: stages('写首行，前往第一个航点', '追加次行，飞往第二个航点'),
    code: String.raw`import json

with open("task.json", encoding="utf-8") as f:
    task = json.load(f)
path = "logs/flight.log"
with open(path, {{write_mode}}, encoding="utf-8") as f:
    f.write(task["first"] + "\n")
with open(path, encoding="utf-8") as f:
    start_records = f.read().splitlines()
x, y = map(int, start_records[0].split(","))
commands = [{"action": "move", "x": x, "y": y, "speed": 12}]
print("写入后行数：", len(start_records))
# @stage
with open(path, {{append_mode}}, encoding="utf-8") as f:
    f.write(task["second"] + "\n")
with open(path, encoding="utf-8") as f:
    records = f.read().splitlines()
if len(records) == 2:
    x, y = map(int, records[1].split(","))
    commands.append({"action": "move", "x": x, "y": y, "speed": 13})
else:
    commands.append({"action": "spin", "turns": 0.5,
                     "direction": "left", "speed": 105})
print("再次写入后行数：", len(records))`,
    watch: ['path', 'start_records', 'records', 'x', 'y'],
    blanks: [
      quoted('write_mode', 'w', '从头写入本轮第一行，允许覆盖旧内容。填写带引号的打开模式。'),
      quoted('append_mode', 'a', '保留旧行，从文件末尾写第二行。填写带引号的打开模式。'),
    ],
  },
  {
    id: 'sensor-cleanup',
    title: '识别过期传感器文件，清理后降落',
    shortTitle: '识别并删除文件',
    topic: '5.4.3 · isfile / remove',
    description: '区分普通文件和同名目录。只清理过期采样文件，保留正常记录及同名目录中的数据。',
    challenge: '切换三种状态，观察文件能否删除以及这一决定如何改变飞行结尾。',
    concept: '文件与目录都可能让 exists 返回 True。isfile 用于确认普通文件，remove 用于删除文件。',
    scenarios: [
      scenario('有一个过期文件', [], {
        'sensor/imu.tmp': '过期惯导',
        'sensor/valid.txt': '请保留',
      }),
      scenario('过期文件不存在', [], {
        'sensor/valid.txt': '请保留',
      }),
      scenario('同名位置是目录', [], {
        'sensor/imu.tmp/warning.txt': '这不是过期文件',
        'sensor/valid.txt': '请保留',
      }),
    ],
    stages: stages('识别路径类型，选择试旋方向', '清理单个文件，按情况回收'),
    code: String.raw`import os

path = "sensor/imu.tmp"
is_stale = os.path.{{check_file}}(path)
is_directory = os.path.isdir(path)
commands = [{"action": "spin", "direction": "right" if is_stale else "left",
             "turns": 0.5 if is_directory else 1, "speed": 100}]
print("是普通文件 / 目录：", is_stale, is_directory)
# @stage
if is_stale:
    os.{{remove_file}}(path)
valid = os.path.isfile("sensor/valid.txt")
cleared = not os.path.exists(path) and valid
if cleared:
    commands.append({"action": "return", "height": 16 if is_stale else 10,
                     "speed": 12})
else:
    commands.append({"action": "orbit", "radius": 12, "laps": 1,
                     "direction": "right", "speed": 12})
print("临时路径是否已清理：", cleared)`,
    watch: ['path', 'is_stale', 'is_directory', 'valid', 'cleared'],
    blanks: [
      field('check_file', 'isfile', '只判断该路径是否为普通文件。填 os.path 的函数名。'),
      field('remove_file', 'remove', '只删除选中的单个文件。填 os 的函数名。', ['unlink']),
    ],
  },
  {
    id: 'rotate-logs',
    title: '检查日志大小，决定是否分卷改名',
    shortTitle: '文件大小与改名',
    topic: '5.4.4 · getsize / rename / exists',
    description: '用实际字节数检查日志。只有文件有内容且新文件名可用时，才完成分卷并飞往确认点。',
    challenge: '分别检查空日志、中文日志和已有同名分卷。对照文件预览和字节数，解释为什么汉字数量不等于 UTF-8 字节数。',
    concept: 'getsize 的结果单位是字节。检查目标是否存在，可以避免意外覆盖以前的分卷。',
    scenarios: [
      card('中文日志 · 可分卷', { target: [17, 15] }, [], {
        'logs/flight.log': '北堤采样完成',
      }),
      card('空日志 · 等候数据', { target: [17, 15] }, [], {
        'logs/flight.log': '',
      }),
      card('目标名称已占用', { target: [-22, 12] }, [], {
        'logs/flight.log': '峡谷采样完成\n起降检查完成',
        'logs/flight_01.log': '前次分卷请保留',
      }),
    ],
    stages: stages('检查字节数，调整扫描高度', '判断冲突，分卷或等待'),
    code: String.raw`import os
import json

src = "logs/flight.log"
dst = "logs/flight_01.log"
size = os.path.{{size_reader}}(src)
commands = [{"action": "altitude", "height": 6 + min(size, 26),
             "speed": 12}]
print("日志字节数：", size)
# @stage
blocked = os.path.{{occupied_file}}(dst)
changed = size > 0 and not blocked
if changed:
    os.{{rollover}}(src, dst)
    with open("task.json", encoding="utf-8") as f:
        x, y = json.load(f)["target"]
    commands.append({"action": "move", "x": x, "y": y, "speed": 12})
else:
    commands.append({"action": "spin", "turns": 1 if blocked else 0.5,
                     "direction": "left", "speed": 105})
print("原文件 / 分卷文件存在：", os.path.exists(src), os.path.exists(dst))`,
    watch: ['src', 'dst', 'size', 'blocked', 'changed'],
    blanks: [
      field('size_reader', 'getsize', '读取路径所指文件的字节数。填 os.path 的函数名。'),
      field('occupied_file', 'exists', '确认目标位置是否已被文件或目录占用。'),
      field('rollover', 'rename', '用新名字保存原文件，原路径应消失。'),
    ],
  },
  {
    id: 'relative-route',
    title: '切换到任务目录，读取本区航线',
    shortTitle: '当前目录与相对路径',
    topic: '5.4.2 拓展 · getcwd / chdir / join',
    description: '两个工作目录里各有一份同名的路线文件。进入正确目录后，才能按相对路径读取对应的巡飞圈数。',
    challenge: '同一条相对路径从不同目录出发，可能找到什么内容？切换任务区，比较半圈和整圈 8 字。',
    concept: '相对路径从当前工作目录开始解析。返回原目录后，后续相对路径重新以原目录为起点。',
    scenarios: [
      card('山岗区 · 半圈 8 字', { zone: 'hill', target: [11, 9] }, [], {
        'routes/hill/config/loops.txt': '0.5',
        'routes/bay/config/loops.txt': '1',
      }),
      card('河湾区 · 整圈 8 字', { zone: 'bay', target: [-13, -10] }, [], {
        'routes/hill/config/loops.txt': '0.5',
        'routes/bay/config/loops.txt': '1',
      }),
    ],
    stages: stages('进入选定区域的工作目录', '读相对路径，执行本区 8 字'),
    code: String.raw`import os
import json

with open("task.json", encoding="utf-8") as f:
    task = json.load(f)
home = os.getcwd()
os.{{enter_dir}}(os.path.join("routes", task["zone"]))
working = os.{{get_dir}}()
location = os.path.relpath(working, home)
commands = []
if location == os.path.join("routes", task["zone"]):
    x, y = task["target"]
    commands.append({"action": "move", "x": x, "y": y, "speed": 12})
print("当前任务目录：", location)
# @stage
route_file = os.path.{{join_relative}}("config", "loops.txt")
with open(route_file, encoding="utf-8") as f:
    loops = float(f.read())
commands.append({"action": "figure8", "loops": loops,
                 "scale": 13, "speed": 12})
os.chdir(home)
print("读到的圈数：", loops)`,
    watch: ['location', 'route_file', 'loops'],
    blanks: [
      field('enter_dir', 'chdir', '切换 Python 的当前工作目录。填 os 的函数名。'),
      field('get_dir', 'getcwd', '读取当前工作目录的完整路径。填 os 的函数名。'),
      field('join_relative', 'join', '拼接子目录名和文件名。填 os.path 的函数名。'),
    ],
  },
  {
    id: 'directory-capstone',
    title: '出发、巡检、归档、返航',
    shortTitle: '任务归档挑战',
    topic: '5.4 综合 · 建目录 / 写日志 / 巡检 / 重命名',
    description: '用一份程序搭建采集目录、存储航点并复核归档。数据相符时，无人机按任务卡巡航并返回起点。',
    challenge: '换一张任务卡挑战。检查实际飞过的航点数、最终目录名字和返航后高度。',
    concept: '从建目录到归档，文件路径贯穿每一步。打印遍历结果，并读取重命名后的文件，可以核对整个链条。',
    scenarios: [
      card('三区巡检 · 低空复核', { id: 'MIS-SOUTH', height: 8, points: [[13, 8], [-11, 13], [-12, -12]] }, ['uav_data']),
      card('四区巡检 · 高空复核', { id: 'MIS-TOWER', height: 27, points: [[18, 14], [-15, 12], [-19, -13], [15, -13]] }, ['uav_data']),
    ],
    stages: stages('搭建采集任务树，调到巡检高度', '写入航点并巡航', '归档并验证后返航'),
    code: String.raw`import os
import json

with open("task.json", encoding="utf-8") as f:
    task = json.load(f)
root = os.path.{{build_root}}("uav_data", task["id"])
logs = os.path.join(root, "logs")
os.{{build_logs}}(logs, exist_ok=True)
commands = []
if os.path.isdir(logs):
    commands.append({"action": "altitude", "height": task["height"],
                     "speed": 12})
# @stage
log = os.path.join(logs, "route.json")
with open(log, {{record_route}}, encoding="utf-8") as f:
    json.dump(task["points"], f)
found = False
for current, dirs, files in os.{{inspect_tree}}(root):
    print("目录巡检：", current, dirs, files)
    if current == logs and "route.json" in files:
        found = True
if found:
    with open(log, encoding="utf-8") as f:
        route = json.load(f)
    commands.append({"action": "route", "points": route, "speed": 18})
# @stage
archived = os.path.join(root, "archive")
if found and not os.path.exists(archived):
    os.{{archive_logs}}(logs, archived)
archive_file = os.path.join(archived, "route.json")
if os.path.isfile(archive_file):
    with open(archive_file, encoding="utf-8") as f:
        validated = json.load(f) == task["points"]
    if validated:
        loops = 1 if len(route) == 4 else 0.5
        commands.append({"action": "figure8", "loops": loops,
                         "scale": 9, "speed": 16})
        commands.append({"action": "return", "height": 15, "speed": 16})
    print("归档校验通过：", validated)`,
    watch: ['root', 'found', 'route', 'archive_file', 'validated', 'loops'],
    blanks: [
      field('build_root', 'join', '用任务编号构造任务目录路径。'),
      field('build_logs', 'makedirs', '一次创建任务目录及下一级日志目录。'),
      quoted('record_route', 'w', '从头写入航点 JSON，填写带引号的模式。'),
      field('inspect_tree', 'walk', '逐级检查任务目录及其子目录的文件。'),
      field('archive_logs', 'rename', '把整个日志目录改为归档目录。'),
    ],
  },
];
