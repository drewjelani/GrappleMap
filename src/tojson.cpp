// grapplemap-tojson: export the graph as JSON. The format is documented in doc/json-format.md;
// bump format_version there and here on any incompatible change.

#include "persistence.hpp"
#include "metadata.hpp"
#include "md5.hpp"
#include <boost/program_options.hpp>
#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <iterator>

using namespace GrappleMap;

namespace
{
	int const format_version = 1;

	// Same order as the Joint enum in players.hpp.
	char const * const joint_names[] =
		{ "LeftToe", "RightToe"
		, "LeftHeel", "RightHeel"
		, "LeftAnkle", "RightAnkle"
		, "LeftKnee", "RightKnee"
		, "LeftHip", "RightHip"
		, "LeftShoulder", "RightShoulder"
		, "LeftElbow", "RightElbow"
		, "LeftWrist", "RightWrist"
		, "LeftHand", "RightHand"
		, "LeftFingers", "RightFingers"
		, "Core", "Neck", "Head" };

	static_assert(sizeof(joint_names) / sizeof(joint_names[0]) == joint_count, "joint_names out of sync");

	struct Config
	{
		string db;
		string output;
		bool pretty;
	};

	optional<Config> config_from_args(int const argc, char const * const * const argv)
	{
		namespace po = boost::program_options;

		po::options_description desc("options");
		desc.add_options()
			("help,h", "show this help")
			("db", po::value<string>()->default_value("GrappleMap.txt"), "database file")
			("output", po::value<string>()->default_value("-"), "output file (- for stdout)")
			("pretty", "one node/transition per line (still valid JSON)");

		po::variables_map vm;
		po::store(po::parse_command_line(argc, argv, desc), vm);
		po::notify(vm);

		if (vm.count("help")) { std::cout << desc << '\n'; return nullopt; }

		return Config{vm["db"].as<string>(), vm["output"].as<string>(), vm.count("pretty") != 0};
	}

	void str(std::ostream & o, string const & s)
	{
		o << '"';
		for (unsigned char const c : s)
			switch (c)
			{
				case '"': o << "\\\""; break;
				case '\\': o << "\\\\"; break;
				case '\n': o << "\\n"; break;
				case '\r': o << "\\r"; break;
				case '\t': o << "\\t"; break;
				default:
					if (c < 0x20)
					{
						char buf[8];
						std::snprintf(buf, sizeof buf, "\\u%04x", c);
						o << buf;
					}
					else o << c; // UTF-8 passes through unchanged
			}
		o << '"';
	}

	template<typename Range>
	void strs(std::ostream & o, Range const & r)
	{
		o << '[';
		bool first = true;
		for (auto && s : r)
		{
			if (!first) o << ',';
			first = false;
			str(o, s);
		}
		o << ']';
	}

	// Pose coordinates are stored in the database as integers k/1000 (minus 2 for x and z),
	// so three decimals represent them exactly. Printed without trailing zeros.
	void coord(std::ostream & o, double const d)
	{
		long const milli = std::lround(d * 1000);
		if (milli == 0) { o << '0'; return; }
		char buf[32];
		std::snprintf(buf, sizeof buf, "%.3f", milli / 1000.0);
		string s = buf;
		while (s.back() == '0') s.pop_back();
		if (s.back() == '.') s.pop_back();
		o << s;
	}

	// Shortest decimal that parses back to the same double.
	void real(std::ostream & o, double const d)
	{
		if (d == 0) { o << '0'; return; }
		if (!std::isfinite(d)) error("non-finite number in output");
		char buf[40];
		for (int prec = 1; prec <= 17; ++prec)
		{
			std::snprintf(buf, sizeof buf, "%.*g", prec, d);
			if (std::strtod(buf, nullptr) == d) break;
		}
		o << buf;
	}

	void v3(std::ostream & o, V3 const v, void (*num)(std::ostream &, double))
	{
		o << '['; num(o, v.x); o << ','; num(o, v.y); o << ','; num(o, v.z); o << ']';
	}

	void pose(std::ostream & o, Position const & p)
	{
		o << '[';
		for (auto && pl : playerNums())
		{
			if (pl != player0) o << ',';
			o << '[';
			for (auto && j : joints)
			{
				if (j != joints[0]) o << ',';
				v3(o, p[pl][j], coord);
			}
			o << ']';
		}
		o << ']';
	}

	void endpoint(std::ostream & o, ReorientedNode const & n)
	{
		PositionReorientation const & r = n.reorientation;
		o << "{\"node\":" << n->index
		  << ",\"reorientation\":{\"mirror\":" << r.mirror
		  << ",\"swap_players\":" << r.swap_players
		  << ",\"angle\":";
		real(o, r.reorientation.angle);
		o << ",\"offset\":";
		v3(o, r.reorientation.offset, real);
		o << "}}";
	}

	void steps(std::ostream & o, vector<Step> const & v)
	{
		o << '[';
		bool first = true;
		for (auto && s : v)
		{
			if (!first) o << ',';
			first = false;
			o << "{\"transition\":" << s->index << ",\"reverse\":" << s.reverse << '}';
		}
		o << ']';
	}

	void line_nr(std::ostream & o, optional<unsigned> const & n)
	{
		o << ",\"line_nr\":";
		if (n) o << *n; else o << "null";
	}

	void name(std::ostream & o, vector<string> const & description)
	{
		o << ",\"name\":";
		if (description.empty()) o << "null";
		else str(o, description.front());
	}

	void tojson(Graph const & g, string const & db_md5, bool const pretty, std::ostream & o)
	{
		char const * const nl = pretty ? "\n" : "";

		o << std::boolalpha;
		o << "{\"format\":\"grapplemap\",\"format_version\":" << format_version;
		o << ",\"db_md5\":"; str(o, db_md5);
		o << ",\"joints\":"; strs(o, joint_names);
		o << ",\"tags\":"; strs(o, tags(g));

		o << ",\"nodes\":[" << nl;
		for (auto && n : nodenums(g))
		{
			Graph::Node const & node = g[n];
			if (n.index != 0) o << ',' << nl;
			o << "{\"id\":" << n.index;
			name(o, node.description);
			o << ",\"description\":"; strs(o, node.description);
			o << ",\"tags\":"; strs(o, tags(node));
			o << ",\"properties\":"; strs(o, properties_in_desc(node.description));
			line_nr(o, node.line_nr);
			o << ",\"incoming\":"; steps(o, node.in);
			o << ",\"outgoing\":"; steps(o, node.out);
			o << ",\"pose\":"; pose(o, node.position);
			o << '}';
		}
		o << nl << ']';

		o << ",\"transitions\":[" << nl;
		for (auto && s : seqnums(g))
		{
			Graph::Edge const & e = g[s];
			if (s.index != 0) o << ',' << nl;
			o << "{\"id\":" << s.index;
			name(o, e.description);
			o << ",\"description\":"; strs(o, e.description);
			o << ",\"tags\":"; strs(o, tags(e));
			o << ",\"properties\":"; strs(o, properties_in_desc(e.description));
			o << ",\"detailed\":" << e.detailed;
			o << ",\"bidirectional\":" << e.bidirectional;
			line_nr(o, e.line_nr);
			o << ",\"from\":"; endpoint(o, e.from);
			o << ",\"to\":"; endpoint(o, e.to);
			o << ",\"frames\":[";
			bool first = true;
			for (auto && p : e.positions)
			{
				if (!first) o << ',';
				first = false;
				pose(o, p);
			}
			o << "]}";
		}
		o << nl << "]}\n";
	}
}

int main(int const argc, char const * const * const argv)
{
	try
	{
		optional<Config> const config = config_from_args(argc, argv);
		if (!config) return 0;

		string db;
		{
			std::ifstream f(config->db, std::ios::binary);
			if (!f) error(config->db + ": cannot open");
			db.assign(std::istreambuf_iterator<char>(f), std::istreambuf_iterator<char>());
		}

		Graph const g = loadGraph(config->db);
		string const hash = MD5(db).hexdigest();

		if (config->output == "-")
			tojson(g, hash, config->pretty, std::cout);
		else
		{
			ofstream f(config->output, std::ios::binary);
			if (!f) error(config->output + ": cannot open for writing");
			tojson(g, hash, config->pretty, f);
		}
	}
	catch (std::exception const & e)
	{
		std::cerr << "error: " << e.what() << '\n';
		return 1;
	}
}
