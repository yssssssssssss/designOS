import { query } from '../utils/db';
import bcrypt from 'bcryptjs';

async function seed() {
  console.log('Seeding database...');

  // Create test users
  const password = await bcrypt.hash('1111', 10);

  const users = [
    { username: 'admin', email: 'admin@designos.com', display_name: '管理员', role: 'admin', tags: ['all'] },
    { username: 'requester1', email: 'req1@designos.com', display_name: '产品经理A', role: 'requester', tags: ['app', 'h5'] },
    { username: 'leader1', email: 'leader1@designos.com', display_name: '设计Leader张', role: 'design_leader', tags: ['app', 'h5', 'web'] },
    { username: 'designer1', email: 'designer1@designos.com', display_name: '设计师李', role: 'designer', tags: ['app', 'h5'] },
    { username: 'designer2', email: 'designer2@designos.com', display_name: '设计师王', role: 'designer', tags: ['web', 'pc'] },
  ];

  for (const user of users) {
    await query(
      `INSERT INTO users (username, email, password_hash, display_name, role, tags)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (username) DO NOTHING`,
      [user.username, user.email, password, user.display_name, user.role, user.tags]
    );
  }

  await query(
    `UPDATE users d
     SET design_leader_id = l.id
     FROM users l
     WHERE d.username IN ('designer1', 'designer2')
       AND d.role = 'designer'
       AND l.username = 'leader1'
       AND l.role = 'design_leader'`
  );

  // Create mock design assets
  const assets = [
    { name: '商品卡V3', type: 'component', tags: ['app', 'h5'] },
    { name: '大促Banner模板', type: 'template', tags: ['h5', 'web'] },
    { name: '优惠券组件', type: 'component', tags: ['app', 'h5', 'web'] },
    { name: '倒计时组件', type: 'component', tags: ['app', 'h5'] },
    { name: '空状态插画', type: 'illustration', tags: ['app', 'h5', 'web'] },
  ];

  for (const asset of assets) {
    await query(
      `INSERT INTO design_assets (name, type, tags)
       VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [asset.name, asset.type, asset.tags]
    );
  }

  // Create mock competitor references
  const competitors = [
    { name: '淘宝618女装会场', platform: '淘宝', category: '电商大促', tags: ['h5', 'web'] },
    { name: '京东PLUS会员页', platform: '京东', category: '会员体系', tags: ['app', 'h5'] },
    { name: '抖音商城首页', platform: '抖音', category: '内容电商', tags: ['app'] },
    { name: '拼多多百亿补贴', platform: '拼多多', category: '促销活动', tags: ['app', 'h5'] },
  ];

  for (const comp of competitors) {
    await query(
      `INSERT INTO competitor_references (name, platform, category, tags)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [comp.name, comp.platform, comp.category, comp.tags]
    );
  }

  console.log('Seed completed!');
  process.exit(0);
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
